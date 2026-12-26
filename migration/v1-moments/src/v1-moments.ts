import type { EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { mintImportShortIDs } from '@heynixie/kernel/import';
import { TOOL_USE_SHORT_ID_PREFIX } from '@heynixie/moments/import';
import type { ReadTransaction } from '@heynixie/storage';
import type {
  FeatureImporter,
  ImportReport,
  Mismatch,
  StagedStore,
  TableAccount,
  V1Source,
} from '@heynixie/v1-import/extension';
import { buildMomentEvents } from './build-moment-events.ts';
import { collectMomentMismatches } from './collect-moment-mismatches.ts';
import type { StagedMomentEvent } from './collect-moment-mismatches.ts';
import {
  FORGOTTEN_REASON,
  LOST_LINK_REASON,
  LOST_REASON,
  collectMomentPlan,
} from './plan/collect-moment-plan.ts';
import { readStagedMomentSource } from './read-staged-moment-source.ts';
import { readV1MomentSource } from './read-v1-moment-source.ts';
import type { MomentPlan, V1MomentSource } from './types.ts';

// Imports the v1 moments with their IDs, words, links and retirement, after the conversation
// importer has written the messages that a moment points at. It copies each tool use of a stretch
// into its moment, because v1 only pointed at them and v2 holds them nowhere else.
export function v1Moments(): FeatureImporter {
  return {
    name: 'moments',
    tables: ['moments', 'moment_reflections', 'moment_links'],
    check: (source) => Promise.resolve(collectMomentPlan(readV1MomentSource(source)).refusals),
    run: (source, target) => runMomentImport(source, target),
    verify: (source, target) => readMismatches(source, target),
  };
}

async function runMomentImport(source: V1Source, target: StagedStore): Promise<ImportReport> {
  const staged = await readStagedMomentSource(readV1MomentSource(source), target);

  const plan = collectMomentPlan(staged);

  if (plan.refusals.length > 0) {
    return { counts: {}, accounted: {}, excluded: [], refusals: plan.refusals };
  }

  const result = await target.write(async (tx, log) => {
    const newShortID = await mintImportShortIDs(tx, log, {
      prefix: TOOL_USE_SHORT_ID_PREFIX,
      count: countAll(plan, (moment) => moment.toolUses.length),
      ids: { bytes: (count) => crypto.getRandomValues(new Uint8Array(count)) },
    });

    const records = buildMomentEvents(plan.moments, {
      actors: target.actors,
      eventIDOf: target.eventIDOf,
      newID: () => crypto.randomUUID(),
      newShortID,
    });

    return importEvents(tx, log, records);
  });

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported moment event (${result.reason}): ${result.detail}`,
    );
  }

  return {
    counts: {
      'moments.moments': plan.moments.length,
      'moments.retired': plan.moments.filter((moment) => moment.retired !== null).length,
      'moments.toolUses': countAll(plan, (moment) => moment.toolUses.length),
      'moments.links': countAll(plan, (moment) => moment.links.length),
      'moments.skipped': plan.skipped.length,
    },
    ...collectAccounts(staged, plan),
    unseen: plan.moments
      .filter((moment) => moment.unseenMessages > 0)
      .map((moment) => ({
        what: `v1 moment ${moment.shortID}`,
        detail: `${moment.unseenMessages} messages of it, said on a task's thread or on a phone call, stay only in imported history, so it shows without them`,
      })),
  };
}

type PlannedMoment = MomentPlan['moments'][number];

function countAll(plan: MomentPlan, count: (moment: PlannedMoment) => number): number {
  return plan.moments.reduce((sum, moment) => sum + count(moment), 0);
}

// Every row of each claimed table is part of a moment that arrives, or left out with its moment.
function collectAccounts(
  source: V1MomentSource,
  plan: MomentPlan,
): Pick<ImportReport, 'accounted' | 'excluded'> {
  const rows = {
    moments: source.moments.map((moment) => moment.momentID),
    moment_reflections: source.reflectionMomentIDs,
    moment_links: source.links.map((link) => link.momentID),
  };

  const reasonOf = new Map(plan.skipped.map((moment) => [moment.momentID, moment.reason]));

  const lostLinks = countAll(plan, (moment) => moment.lostLinks);

  return {
    accounted: Object.fromEntries(
      Object.entries(rows).map(([table, momentIDs]): [string, TableAccount] => {
        const skipped =
          momentIDs.filter((id) => reasonOf.has(id)).length +
          (table === 'moment_links' ? lostLinks : 0);

        return [
          table,
          {
            kind: 'rows',
            imported: momentIDs.length - skipped,
            skipped,
            pending: 0,
            unrepresentable: 0,
          },
        ];
      }),
    ),
    excluded: [
      ...Object.entries(rows).flatMap(([table, momentIDs]) =>
        [FORGOTTEN_REASON, LOST_REASON].map((reason) => ({
          table,
          rows: momentIDs.filter((id) => reasonOf.get(id) === reason).length,
          reason,
        })),
      ),
      { table: 'moment_links', rows: lostLinks, reason: LOST_LINK_REASON },
    ].filter((left) => left.rows > 0),
  };
}

async function readMismatches(source: V1Source, target: StagedStore): Promise<Mismatch[]> {
  const staged = await readStagedMomentSource(readV1MomentSource(source), target);

  const plan = collectMomentPlan(staged);

  if (plan.refusals.length > 0) {
    return plan.refusals.map((refusal) => ({ what: refusal.code, detail: refusal.detail }));
  }

  const expected = buildMomentEvents(plan.moments, {
    actors: target.actors,
    eventIDOf: target.eventIDOf,
    newID: () => crypto.randomUUID(),
    newShortID: () => '',
  });

  const found = await target.read((tx, log) => readMomentEvents(tx, log));

  return collectMomentMismatches(expected, found);
}

const PAGE_SIZE = 1000;

// The imported events of moments, in log order.
async function readMomentEvents(tx: ReadTransaction, log: EventLog): Promise<StagedMomentEvent[]> {
  const found: StagedMomentEvent[] = [];
  let afterSeq = 0;

  for (;;) {
    const page = await log.read(tx, { afterSeq, limit: PAGE_SIZE });

    for (const event of page) {
      if (event.origin !== 'imported' || !event.kind.startsWith('moments.')) {
        continue;
      }

      const read = await log.readPayload(tx, event.eventID);

      found.push({
        kind: event.kind,
        atMs: event.atMs,
        actorID: event.actorID,
        subject: event.subject,
        shortID: event.shortID,
        references: event.references,
        clear: event.clear,
        payload: read.kind === 'present' ? read.payload : null,
      });
    }

    const last = page.at(-1);

    if (last === undefined) {
      return found;
    }

    afterSeq = last.seq;
  }
}
