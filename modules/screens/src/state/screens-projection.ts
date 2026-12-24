import { parseStored } from '@heynixie/kernel';
import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { LAYOUT_KINDS, SCREEN_KINDS, WAKES } from '../constants.ts';
import {
  connectedClear,
  layoutRestoredClear,
  layoutSavedClear,
  layoutSetClear,
  placedClear,
  shownClear,
  switchedClear,
  tappedClear,
  wokeTimes,
} from '../events/constants.ts';
import type { ScreensTables } from '../types.ts';
import { formatContents, listRegionContents } from './pick-region-content.ts';
import type { RegionContent } from './pick-region-content.ts';

// Reads only the clear part of each event, which a forget keeps. So a forgotten show or grid leaves the
// row that names its event, and whoever opens the event finds no words.
export const screensProjection: Projection<ScreensTables> = {
  name: 'screens',
  version: 1,
  kinds: [...Object.values(SCREEN_KINDS), ...Object.values(LAYOUT_KINDS)],
  reset: async (db) => {
    await db.deleteFrom('screens_screens').execute();
    await db.deleteFrom('screens_regions').execute();
    await db.deleteFrom('screens_layouts').execute();
  },
  apply: (db, event) => writeEvent(db, event),
  forget: async (db, event) => {
    if (event.kind === LAYOUT_KINDS.saved) {
      await removeLayout(db, event.subject.id);

      return;
    }

    // A rebuild gives an erased event to forget alone, at its place in the log. Live, the row holds the
    // event already, and perhaps newer ones.
    const row = await readScreenRow(db, event.subject.id);

    if (row !== undefined && row.last_seq < event.seq && event.isClearLost !== true) {
      await writeEvent(db, event);
    }
  },
};

type ScreensDb = Transaction<ScreensTables>;

async function writeEvent(db: ScreensDb, event: EventEnvelope): Promise<void> {
  const screenID = event.subject.id;

  await match(event.kind)
    .with(SCREEN_KINDS.connected, () => writeConnected(db, event))
    .with(SCREEN_KINDS.disconnected, () =>
      writeScreen(db, event, { is_online: 0, online_changed_at_ms: event.atMs }),
    )
    .with(SCREEN_KINDS.switched, () => {
      const clear = parseStored(event.kind, switchedClear, event.clear);

      return writeScreen(db, event, { is_on: clear.isOn ? 1 : 0 });
    })
    .with(SCREEN_KINDS.removed, async () => {
      await db.deleteFrom('screens_screens').where('screen_id', '=', screenID).execute();
      await db.deleteFrom('screens_regions').where('screen_id', '=', screenID).execute();
      await db.deleteFrom('screens_layouts').where('screen_id', '=', screenID).execute();
    })
    .with(SCREEN_KINDS.shown, () => writeShown(db, event))
    .with(SCREEN_KINDS.idleSet, () => writeScreen(db, event, { idle_event_id: event.eventID }))
    .with(SCREEN_KINDS.layoutSet, () => writeLayoutSet(db, event))
    .with(SCREEN_KINDS.layoutRestored, () => writeLayoutRestored(db, event))
    .with(SCREEN_KINDS.placed, () => writePlaced(db, event))
    .with(SCREEN_KINDS.tapped, () => writeTapped(db, event))
    .with(LAYOUT_KINDS.saved, () => writeLayoutSaved(db, event))
    .with(LAYOUT_KINDS.removed, () => removeLayout(db, screenID))
    .otherwise(() => Promise.resolve());
}

// A screen's first connection makes its row. A show that waited for the screen starts now.
async function writeConnected(db: ScreensDb, event: EventEnvelope): Promise<void> {
  const clear = parseStored(event.kind, connectedClear, event.clear);

  const row = await readScreenRow(db, event.subject.id);

  if (row === undefined) {
    await db
      .insertInto('screens_screens')
      .values({
        screen_id: event.subject.id,
        session_id: clear.sessionID,
        is_wall: clear.isWall ? 1 : 0,

        // nobody is asked before a browser of yours shows something, and a wall screen starts dark
        is_on: clear.isWall ? 0 : 1,
        is_online: 1,
        online_changed_at_ms: event.atMs,
        show_event_id: null,
        show_ends_at_ms: null,
        show_waits_ms: null,
        idle_event_id: null,
        layout_event_id: null,
        woke_at_ms: '[]',
        last_seq: event.seq,
      })
      .execute();

    return;
  }

  await writeScreen(db, event, {
    is_online: 1,
    online_changed_at_ms: event.atMs,
    ...(row.show_waits_ms === null
      ? {}
      : { show_waits_ms: null, show_ends_at_ms: event.atMs + row.show_waits_ms }),
  });
}

function readScreenRow(db: ScreensDb, screenID: string) {
  return db
    .selectFrom('screens_screens')
    .selectAll()
    .where('screen_id', '=', screenID)
    .executeTakeFirst();
}

async function writeScreen(
  db: ScreensDb,
  event: EventEnvelope,
  changes: Partial<ScreensTables['screens_screens']>,
): Promise<void> {
  await db
    .updateTable('screens_screens')
    .set({ ...changes, last_seq: event.seq })
    .where('screen_id', '=', event.subject.id)
    .execute();
}

async function writeShown(db: ScreensDb, event: EventEnvelope): Promise<void> {
  const clear = parseStored(event.kind, shownClear, event.clear);
  const isTimed = clear.lastsMs !== null && !clear.isWaiting;

  await writeScreen(db, event, {
    show_event_id: event.eventID,
    show_ends_at_ms: isTimed ? event.atMs + (clear.lastsMs ?? 0) : null,
    show_waits_ms: clear.isWaiting ? clear.lastsMs : null,
  });
}

const BLANK = { contents: '[]' } as const;

// A region that the new grid keeps by its name keeps what it shows.
async function writeLayoutSet(db: ScreensDb, event: EventEnvelope): Promise<void> {
  const clear = parseStored(event.kind, layoutSetClear, event.clear);
  const kept = clear.regions.filter((region) => region.isKept).map((region) => region.regionID);

  await db
    .deleteFrom('screens_regions')
    .where('screen_id', '=', event.subject.id)
    .where('region_id', 'not in', kept)
    .execute();

  for (const [place, region] of clear.regions.entries()) {
    await db
      .insertInto('screens_regions')
      .values({ ...BLANK, screen_id: event.subject.id, region_id: region.regionID, place })
      .onConflict((conflict) => conflict.columns(['screen_id', 'region_id']).doUpdateSet({ place }))
      .execute();
  }

  await writeScreen(db, event, {
    layout_event_id: clear.regions.length === 0 ? null : event.eventID,
  });
}

async function writeLayoutRestored(db: ScreensDb, event: EventEnvelope): Promise<void> {
  const clear = parseStored(event.kind, layoutRestoredClear, event.clear);

  await db.deleteFrom('screens_regions').where('screen_id', '=', event.subject.id).execute();

  for (const [place, region] of clear.regions.entries()) {
    await db
      .insertInto('screens_regions')
      .values({
        ...BLANK,
        screen_id: event.subject.id,
        region_id: region.regionID,
        place,
        contents: formatContents(toRestored(region, clear.actionID, event.seq)),
      })
      .execute();
  }

  await writeScreen(db, event, { layout_event_id: event.eventID });
}

function toRestored(
  region: z.infer<typeof layoutRestoredClear>['regions'][number],
  actionID: string,
  seq: number,
): readonly RegionContent[] {
  return region.shownID === null || region.instanceID === null
    ? []
    : [{ shownID: region.shownID, instanceID: region.instanceID, endsAtMs: null, actionID, seq }];
}

async function writePlaced(db: ScreensDb, event: EventEnvelope): Promise<void> {
  const clear = parseStored(event.kind, placedClear, event.clear);

  const row = await db
    .selectFrom('screens_regions')
    .selectAll()
    .where('screen_id', '=', event.subject.id)
    .where('region_id', '=', clear.regionID)
    .executeTakeFirst();

  await writeScreen(db, event, {});

  if (row !== undefined) {
    const contents = toPlaced(clear, event.seq, listRegionContents(row, event.atMs));

    await db
      .updateTable('screens_regions')
      .set({ contents: formatContents(contents) })
      .where('screen_id', '=', event.subject.id)
      .where('region_id', '=', clear.regionID)
      .execute();
  }
}

// How many things a region remembers below what it shows.
const MAX_COVERED = 15;

function toPlaced(
  clear: z.infer<typeof placedClear>,
  seq: number,
  before: readonly RegionContent[],
): readonly RegionContent[] {
  if (clear.shownID === null || clear.instanceID === null) {
    return [];
  }

  const placed = {
    shownID: clear.shownID,
    instanceID: clear.instanceID,
    endsAtMs: clear.endsAtMs,
    actionID: clear.actionID,
    seq,
  };

  return [placed, ...(clear.atEnd === 'previous' ? before.slice(0, MAX_COVERED) : [])];
}

// Keeps the times of the newest taps that woke the assistant, as many as its limit counts.
async function writeTapped(db: ScreensDb, event: EventEnvelope): Promise<void> {
  const clear = parseStored(event.kind, tappedClear, event.clear);

  const row = await readScreenRow(db, event.subject.id);

  if (row !== undefined) {
    const woke = clear.hasWoken ? [event.atMs] : [];
    const before = wokeTimes.parse(JSON.parse(row.woke_at_ms));

    await writeScreen(db, event, {
      woke_at_ms: JSON.stringify([...before, ...woke].slice(-WAKES.count)),
    });
  }
}

async function writeLayoutSaved(db: ScreensDb, event: EventEnvelope): Promise<void> {
  const clear = parseStored(event.kind, layoutSavedClear, event.clear);

  const values = {
    screen_id: clear.screenID,
    event_id: event.eventID,
    saved_at_ms: event.atMs,
    instances: JSON.stringify(clear.regions),
  };

  await db
    .insertInto('screens_layouts')
    .values({ layout_id: event.subject.id, ...values })
    .onConflict((conflict) => conflict.column('layout_id').doUpdateSet(values))
    .execute();
}

async function removeLayout(db: ScreensDb, layoutID: string): Promise<void> {
  await db.deleteFrom('screens_layouts').where('layout_id', '=', layoutID).execute();
}
