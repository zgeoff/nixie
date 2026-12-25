import type { EventLog, Reference } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { mintImportShortIDs } from '@heynixie/kernel/import';
import type { ReadTransaction } from '@heynixie/storage';
import type {
  FeatureImporter,
  ImportReport,
  Mismatch,
  StagedStore,
  Unseen,
  V1Source,
} from '@heynixie/v1-import/extension';
import { z } from 'zod';
import { buildPlaceRecord } from './build-place-record.ts';
import { collectPlaceMismatches } from './collect-place-mismatches.ts';
import type { StagedPlaceEvent } from './collect-place-mismatches.ts';
import { PLACE_SHORT_ID_PREFIX, PLACE_SUBJECT_TYPE, PLACE_TABLES } from './constants.ts';
import { collectPlacePlan } from './plan/collect-place-plan.ts';
import { readV1PlaceSource } from './read-v1-place-source.ts';
import type { PlacePlan, PlannedPlace } from './types.ts';

type PickPlaceID = (place: PlannedPlace) => string;

// Imports the places you marked known in v1, and the ones you blocked, into the places feature. Every
// refusal comes from check, before any write.
export function v1Places(): FeatureImporter {
  const minted = new Map<string, string>();

  // An entry keeps its v1 ID. A block that only a rule held gets one ID, which the history references
  // name before the place is written.
  const pickPlaceID: PickPlaceID = (place) => {
    const id = place.entry?.placeID ?? minted.get(place.text) ?? crypto.randomUUID();

    minted.set(place.text, id);

    return id;
  };

  return {
    name: 'places',
    tables: PLACE_TABLES,
    check: async (source) => {
      const plan = await readCheckedPlan(source);

      return plan.refusals;
    },
    historyReferences: async (source) => {
      const plan = await readPlan(source);

      return collectHistoryCopies(plan.places, pickPlaceID);
    },
    run: (source, target) => runPlacesImport(source, target, pickPlaceID),
    verify: (source, target) => readMismatches(source, target),
  };
}

// A source that lacks a table or a column, or holds a value v1 never wrote, is damaged. The detail
// names the column at most, because a value could be somebody's address.
async function readCheckedPlan(source: V1Source): Promise<PlacePlan> {
  try {
    return await readPlan(source);
  } catch (error) {
    const found = pickDamage(error);

    if (found === null) {
      throw error;
    }

    return {
      places: [],
      refusals: [
        {
          code: 'source-damaged',
          detail: `v1's places can't be read: ${found}. Restore the v1 data from a backup taken by v1, and import again.`,
        },
      ],
      excluded: [],
      hasBlockRuleChanges: false,
      hasOldBlocks: false,
    };
  }
}

async function readPlan(source: V1Source): Promise<PlacePlan> {
  const places = await readV1PlaceSource(source);

  return collectPlacePlan(places);
}

function pickDamage(error: unknown): string | null {
  if (error instanceof z.ZodError) {
    const columns = error.issues.map((issue) => issue.path.join('.'));

    return `a value that v1 never wrote is in ${columns.join(', ')}`;
  }

  return error instanceof Error && error.name === 'SQLiteError' ? error.message : null;
}

// Each v1 record about a place holds a copy of its words, so a forget of the place erases it too.
function collectHistoryCopies(
  places: readonly PlannedPlace[],
  pickPlaceID: PickPlaceID,
): ReadonlyMap<number, readonly Reference[]> {
  const references = new Map<number, readonly Reference[]>();

  for (const place of places) {
    const target = { type: PLACE_SUBJECT_TYPE, id: pickPlaceID(place) };

    for (const sequence of place.sequences) {
      references.set(sequence, [{ role: 'copies', target }]);
    }
  }

  return references;
}

async function runPlacesImport(
  source: V1Source,
  target: StagedStore,
  pickPlaceID: PickPlaceID,
): Promise<ImportReport> {
  const plan = await readPlan(source);

  if (plan.refusals.length > 0) {
    throw new Error(
      `run called on a source that check refused: ${plan.refusals.map((refusal) => refusal.code).join(', ')}`,
    );
  }

  const unlisted = plan.places.filter((place) => place.entry === null).length;

  const result = await target.write(async (tx, log) => {
    const newShortID = await mintImportShortIDs(tx, log, {
      prefix: PLACE_SHORT_ID_PREFIX,
      count: unlisted,
      ids: { bytes: (count) => crypto.getRandomValues(new Uint8Array(count)) },
    });

    return importEvents(
      tx,
      log,
      plan.places.map((place) =>
        buildPlaceRecord(
          place,
          {
            eventID: crypto.randomUUID(),
            placeID: pickPlaceID(place),
            shortID: place.entry?.shortID ?? newShortID(),
          },
          target,
        ),
      ),
    );
  });

  if (result.kind === 'refused') {
    throw new Error(`the event log refused an imported place (${result.reason}): ${result.detail}`);
  }

  return {
    counts: {
      'places.known': plan.places.filter((place) => place.level === 'known').length,
      'places.blocked': plan.places.filter((place) => place.level === 'blocked').length,
      'places.blockedByRuleAlone': unlisted,
    },
    accounted: Object.fromEntries(
      PLACE_TABLES.map((table) => [
        table,
        {
          kind: 'rows',
          imported: table === 'places' ? plan.places.length - unlisted : 0,
          skipped: plan.excluded
            .filter((entry) => entry.table === table)
            .reduce((sum, entry) => sum + entry.rows, 0),
          pending: 0,
          unrepresentable: 0,
        },
      ]),
    ),
    excluded: plan.excluded,
    unseen: collectUnseen(plan),
  };
}

// Where v1 wrote the places of its two block rules that a forget of the place doesn't reach.
function collectUnseen(plan: PlacePlan): readonly Unseen[] {
  const inRules = {
    what: "blocked places in the old records of v1's two block rules",
    detail:
      'The history keeps each old record of the rules place-blocked and place-blocked-personal as it is, with the places it lists. A place that you forget later stays named in them.',
  };

  const inConversations = {
    what: 'blocked places in old conversations',
    detail:
      'When a rule of blocked places stopped a call, the answer to the call stays in its conversation, and can name the places on the list. Forgetting a place leaves that answer as it is. Forgetting the conversation erases it.',
  };

  return [
    ...(plan.hasBlockRuleChanges ? [inRules] : []),
    ...(plan.hasOldBlocks ? [inConversations] : []),
  ];
}

async function readMismatches(source: V1Source, target: StagedStore): Promise<readonly Mismatch[]> {
  const plan = await readPlan(source);
  const events = await target.read((tx, log) => readStagedPlaces(tx, log));

  return collectPlaceMismatches(plan.places, events, target);
}

const PAGE_SIZE = 1000;

async function readStagedPlaces(
  tx: ReadTransaction,
  log: EventLog,
): Promise<readonly StagedPlaceEvent[]> {
  const found: StagedPlaceEvent[] = [];
  let afterSeq = 0;

  for (;;) {
    const page = await log.read(tx, { afterSeq, limit: PAGE_SIZE });

    for (const event of page.filter((one) => one.subject.type === PLACE_SUBJECT_TYPE)) {
      const payload = await log.readPayload(tx, event.eventID);

      found.push({
        kind: event.kind,
        atMs: event.atMs,
        actorID: event.actorID,
        subject: event.subject,
        shortID: event.shortID,
        references: event.references,
        clear: event.clear,
        payload: payload.kind === 'present' ? payload.payload : null,
      });
    }

    const last = page.at(-1);

    if (last === undefined) {
      return found;
    }

    afterSeq = last.seq;
  }
}
