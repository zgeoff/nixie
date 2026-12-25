import { SESSION_SUBJECT_TYPE } from '@heynixie/coding';
import type { EventLog, Reference } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { mintImportShortIDs } from '@heynixie/kernel/import';
import type { ReadTransaction } from '@heynixie/storage';
import type {
  ConversionItem,
  ConversionReport,
  FeatureImporter,
  ImportReport,
  Mismatch,
  StagedStore,
  Unseen,
  V1Source,
} from '@heynixie/v1-import/extension';
import { z } from 'zod';
import { buildSessionRecords } from './build-session-records.ts';
import { collectSessionMismatches } from './collect-session-mismatches.ts';
import type { StagedSessionEvent } from './collect-session-mismatches.ts';
import { CODING_TABLES, SESSION_SHORT_ID_PREFIX } from './constants.ts';
import { collectCodingPlan } from './plan/collect-coding-plan.ts';
import { readV1CodingSource } from './read-v1-coding-source.ts';
import type { CodingPlan, PlannedSession } from './types.ts';

type PickSessionID = (session: PlannedSession) => string;

// Imports the coding sessions that v1 started or joined into the coding feature. An open one stays
// followed, and nixie reads on from v1's place once you connect the service. Every refusal comes from
// check, before any write.
export function v1Coding(): FeatureImporter {
  const minted = new Map<string, string>();

  // The history references name a session before it is written.
  const pickSessionID: PickSessionID = (session) => {
    const key = JSON.stringify([session.adapter, session.externalID]);
    const id = minted.get(key) ?? crypto.randomUUID();

    minted.set(key, id);

    return id;
  };

  return {
    name: 'coding',
    tables: CODING_TABLES,
    check: async (source) => {
      const plan = await readCheckedPlan(source);

      return plan.refusals;
    },
    historyReferences: async (source) => {
      const plan = await readPlan(source);

      return collectHistoryCopies(plan.sessions, pickSessionID);
    },
    run: (source, target) => runCodingImport(source, target, pickSessionID),
    convert: async (source) => {
      const plan = await readPlan(source);

      return buildConversion(plan);
    },
    verify: (source, target) => readMismatches(source, target),
  };
}

// A source that lacks a table or a column, or holds a value v1 never wrote, is damaged. The detail
// names the column at most, because a value could be a session's words.
async function readCheckedPlan(source: V1Source): Promise<Pick<CodingPlan, 'refusals'>> {
  try {
    return await readPlan(source);
  } catch (error) {
    const found = pickDamage(error);

    if (found === null) {
      throw error;
    }

    return {
      refusals: [
        {
          code: 'source-damaged',
          detail: `v1's coding sessions can't be read: ${found}. Restore the v1 data from a backup taken by v1, and import again.`,
        },
      ],
    };
  }
}

async function readPlan(source: V1Source): Promise<CodingPlan> {
  const coding = await readV1CodingSource(source);

  return collectCodingPlan(coding);
}

function pickDamage(error: unknown): string | null {
  if (error instanceof z.ZodError) {
    const columns = error.issues.map((issue) => issue.path.join('.'));

    return `a value that v1 never wrote is in ${columns.join(', ')}`;
  }

  return error instanceof Error && error.name === 'SQLiteError' ? error.message : null;
}

// Each v1 record with a session's words holds a copy of them, so a forget of the session erases it
// too.
function collectHistoryCopies(
  sessions: readonly PlannedSession[],
  pickSessionID: PickSessionID,
): ReadonlyMap<number, readonly Reference[]> {
  const references = new Map<number, readonly Reference[]>();

  for (const session of sessions) {
    const target = { type: SESSION_SUBJECT_TYPE, id: pickSessionID(session) };

    for (const sequence of session.sequences) {
      references.set(sequence, [...(references.get(sequence) ?? []), { role: 'copies', target }]);
    }
  }

  return references;
}

const IN_CONVERSATIONS: Unseen = {
  what: 'words of coding sessions in old conversations',
  detail:
    "The history keeps v1's own replies and its lists of sessions as they are, and they can name a session or repeat what it said. Forgetting a session leaves them. Forgetting the conversation erases them.",
};

async function runCodingImport(
  source: V1Source,
  target: StagedStore,
  pickSessionID: PickSessionID,
): Promise<ImportReport> {
  const plan = await readPlan(source);

  if (plan.refusals.length > 0) {
    throw new Error(
      `run called on a source that check refused: ${plan.refusals.map((refusal) => refusal.code).join(', ')}`,
    );
  }

  const result = await target.write(async (tx, log) => {
    const newShortID = await mintImportShortIDs(tx, log, {
      prefix: SESSION_SHORT_ID_PREFIX,
      count: plan.sessions.filter((session) => session.shortID === null).length,
      ids: { bytes: (count) => crypto.getRandomValues(new Uint8Array(count)) },
    });

    return importEvents(
      tx,
      log,
      plan.sessions.flatMap((session) =>
        buildSessionRecords(
          session,
          {
            sessionID: pickSessionID(session),
            shortID: session.shortID ?? newShortID(),
            eventIDs: session.events.map(() => crypto.randomUUID()),
          },
          target,
        ),
      ),
    );
  });

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported coding session (${result.reason}): ${result.detail}`,
    );
  }

  const open = plan.sessions.filter((session) => session.isOpen).length;

  const imported = {
    coding_sessions: plan.imported.bindings,
    coding_session_ids: plan.imported.names,
    coding_start_cursors: 0,
  };

  return {
    counts: { 'coding.open': open, 'coding.over': plan.sessions.length - open },
    accounted: Object.fromEntries(
      CODING_TABLES.map((table) => [
        table,
        {
          kind: 'rows',
          imported: imported[table],
          skipped: plan.excluded
            .filter((entry) => entry.table === table)
            .reduce((sum, entry) => sum + entry.rows, 0),
          pending: 0,
          unrepresentable: 0,
        },
      ]),
    ),
    excluded: plan.excluded,
    unseen: plan.sessions.length === 0 ? [] : [IN_CONVERSATIONS],
  };
}

const CONNECTION: ConversionItem = {
  what: 'the coding service',
  detail: 'the import brings no key: connect the service by hand on the Coding page',
};

// The import can't see a service that v1 was set up for and never used.
function buildConversion(plan: CodingPlan): ConversionReport {
  const wasUsed = plan.sessions.length > 0 || plan.excluded.length > 0;

  return { applied: [], pending: wasUsed ? [CONNECTION] : [], unrepresentable: [] };
}

async function readMismatches(source: V1Source, target: StagedStore): Promise<readonly Mismatch[]> {
  const plan = await readPlan(source);
  const events = await target.read((tx, log) => readStagedSessions(tx, log));

  return collectSessionMismatches(plan.sessions, events, target);
}

const PAGE_SIZE = 1000;

async function readStagedSessions(
  tx: ReadTransaction,
  log: EventLog,
): Promise<readonly StagedSessionEvent[]> {
  const found: StagedSessionEvent[] = [];
  let afterSeq = 0;

  for (;;) {
    const page = await log.read(tx, { afterSeq, limit: PAGE_SIZE });

    for (const event of page.filter((one) => one.subject.type === SESSION_SUBJECT_TYPE)) {
      const payload = await log.readPayload(tx, event.eventID);

      found.push({
        eventID: event.eventID,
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
