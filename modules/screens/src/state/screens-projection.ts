import { parseStored } from '@heynixie/kernel';
import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { LAYOUT_KINDS, SCREEN_KINDS } from '../constants.ts';
import {
  connectedClear,
  layoutRestoredClear,
  layoutSavedClear,
  layoutSetClear,
  placedClear,
  shownClear,
  switchedClear,
} from '../events/constants.ts';
import type { ScreensTables } from '../types.ts';
import { formatContents } from './format-contents.ts';
import { listRegionContents } from './list-region-contents.ts';
import type { RegionContent } from './list-region-contents.ts';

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
    .with(SCREEN_KINDS.tapped, () => writeScreen(db, event, {}))
    .with(LAYOUT_KINDS.saved, () => writeLayoutSaved(db, event))
    .with(LAYOUT_KINDS.removed, () => removeLayout(db, screenID))
    .otherwise(() => Promise.resolve());
}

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

  await writeStartedPlacements(db, event);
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

async function writeStartedPlacements(db: ScreensDb, event: EventEnvelope): Promise<void> {
  const rows = await db
    .selectFrom('screens_regions')
    .selectAll()
    .where('screen_id', '=', event.subject.id)
    .execute();

  for (const row of rows) {
    const contents = listRegionContents(row, event.atMs);

    if (contents.some((content) => content.waitsMs !== undefined)) {
      await db
        .updateTable('screens_regions')
        .set({
          contents: formatContents(contents.map((content) => toStarted(content, event.atMs))),
        })
        .where('screen_id', '=', event.subject.id)
        .where('region_id', '=', row.region_id)
        .execute();
    }
  }
}

function toStarted(content: RegionContent, atMs: number): RegionContent {
  const { waitsMs, ...started } = content;

  return waitsMs === undefined ? content : { ...started, endsAtMs: atMs + waitsMs };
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

// A region that the new grid keeps by its name keeps what it shows.
async function writeLayoutSet(db: ScreensDb, event: EventEnvelope): Promise<void> {
  const clear = parseStored(event.kind, layoutSetClear, event.clear);
  const kept = clear.regions.filter((region) => region.isKept).map((region) => region.regionID);

  await db
    .deleteFrom('screens_regions')
    .where('screen_id', '=', event.subject.id)
    .where('region_id', 'not in', kept)
    .execute();

  for (const region of clear.regions) {
    await db
      .insertInto('screens_regions')
      .values({ screen_id: event.subject.id, region_id: region.regionID, contents: '[]' })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }

  await writeScreen(db, event, {
    layout_event_id: clear.regions.length === 0 ? null : event.eventID,
  });
}

async function writeLayoutRestored(db: ScreensDb, event: EventEnvelope): Promise<void> {
  const clear = parseStored(event.kind, layoutRestoredClear, event.clear);

  await db.deleteFrom('screens_regions').where('screen_id', '=', event.subject.id).execute();

  for (const region of clear.regions) {
    await db
      .insertInto('screens_regions')
      .values({
        screen_id: event.subject.id,
        region_id: region.regionID,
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
    : [
        {
          shownID: region.shownID,
          instanceID: region.instanceID,
          endsAtMs: region.endsAtMs,
          ...(region.waitsMs === undefined ? {} : { waitsMs: region.waitsMs }),
          actionID,
          seq,
        },
        ...region.covered.map((covered) => ({ ...covered, actionID, seq })),
      ];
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
    ...(clear.waitsMs === undefined ? {} : { waitsMs: clear.waitsMs }),
    actionID: clear.actionID,
    seq,
  };

  return [placed, ...(clear.atEnd === 'previous' ? before : [])];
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
