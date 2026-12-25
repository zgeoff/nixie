import type { V1Source } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { V1Moment, V1MomentSource, V1ThreadRecord } from './types.ts';

const momentRow = z.object({
  moment_id: z.string(),
  short_id: z.string(),
  thread: z.string(),
  first_sequence: z.int(),
  last_sequence: z.int(),
  state: z.string(),
});

const linkRow = z.object({ moment_id: z.string(), item_id: z.string(), linked_sequence: z.int() });
const reflectionRow = z.object({ moment_id: z.string() });
const RECORD_COLUMNS = 'sequence, recorded_at, kind, thread, payload, key_id, parent';

// Reads every v1 row that the importer accounts for, and the records of each stretch, from the
// stopped source's private copy. A sealed record's content stays unread: only the staged history
// holds it opened.
export function readV1MomentSource(source: V1Source): V1MomentSource {
  const hasMoments =
    source.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'moments'") !==
    undefined;

  if (!hasMoments) {
    return { moments: [], reflectionMomentIDs: [], links: [], changes: [], stretches: [] };
  }

  const moments = source
    .all(
      'SELECT moment_id, short_id, thread, first_sequence, last_sequence, state FROM moments ORDER BY kept_sequence',
    )
    .map((row) => toMoment(momentRow.parse(row)));

  const changes = source
    .all(
      `SELECT ${RECORD_COLUMNS} FROM records
       WHERE kind IN ('moment_kept', 'moment_edited', 'moment_linked', 'moment_retired')
       ORDER BY sequence`,
    )
    .map((row) => toRecord(row));

  return {
    moments,
    reflectionMomentIDs: source
      .all('SELECT moment_id FROM moment_reflections')
      .map((row) => reflectionRow.parse(row).moment_id),
    links: source
      .all('SELECT moment_id, item_id, linked_sequence FROM moment_links ORDER BY linked_sequence')
      .map((row) => linkRow.parse(row))
      .map((row) => ({
        momentID: row.moment_id,
        itemID: row.item_id,
        sequence: row.linked_sequence,

        // Only the staged store knows.
        isItemThere: true,
      })),
    changes,
    stretches: readStretches(source, moments, changes),
  };
}

function toMoment(row: z.infer<typeof momentRow>): V1Moment {
  return {
    momentID: row.moment_id,
    shortID: row.short_id,
    thread: row.thread,
    firstSequence: row.first_sequence,
    lastSequence: row.last_sequence,
    state: row.state,
  };
}

const recordRow = z.object({
  sequence: z.int(),
  recorded_at: z.int(),
  kind: z.string(),
  thread: z.string().nullable(),
  payload: z.string(),
  key_id: z.string().nullable(),
  parent: z.int().nullable(),
});

function toRecord(row: unknown): V1ThreadRecord {
  const parsed = recordRow.parse(row);
  const payload: unknown = JSON.parse(parsed.payload);

  return {
    sequence: parsed.sequence,
    atMs: parsed.recorded_at,
    kind: parsed.kind,
    thread: parsed.thread,
    payload: isRecord(payload) ? payload : {},
    content: parsed.key_id === null ? { kind: 'open', fields: {} } : { kind: 'unread' },
    messageSeq: null,
    parent: parsed.parent,
    callSequence: null,
  };
}

const spanPayload = z.object({
  momentID: z.string(),
  firstSequence: z.int(),
  lastSequence: z.int(),
});

const movedPayload = z.object({
  momentID: z.string(),
  change: spanPayload.omit({ momentID: true }),
});

// The messages and tool uses inside each span that a moment has had. One that began before the span
// or ended after it comes with every record of its call.
function readStretches(
  source: V1Source,
  moments: readonly V1Moment[],
  changes: readonly V1ThreadRecord[],
): readonly V1ThreadRecord[] {
  const threads = new Map(
    moments
      .filter((moment) => moment.state === 'active' || moment.state === 'retired')
      .map((moment) => [moment.momentID, moment.thread]),
  );

  const found = new Map<number, V1ThreadRecord>();

  const actions = readActionRecords(source);

  for (const change of changes) {
    const moved = movedPayload.safeParse(change.payload).data;

    const span =
      moved === undefined
        ? spanPayload.safeParse(change.payload).data
        : { momentID: moved.momentID, ...moved.change };

    const thread = span === undefined ? undefined : threads.get(span.momentID);

    if (span === undefined || thread === undefined) {
      continue;
    }

    const inside = source
      .all(
        `SELECT ${RECORD_COLUMNS} FROM records
         WHERE thread = ? AND sequence BETWEEN ? AND ? AND kind IN
           ('owner_message', 'model.reply', 'task_message', 'call.spoke', 'tool_called',
             'tool_result', 'action.outcome')`,
        thread,
        span.firstSequence,
        span.lastSequence,
      )
      .map((row) => toRecord(row));

    const calls = new Set(
      inside.flatMap((record) => pickCallSequence(record, actions.calls) ?? []),
    );

    const ofCalls: V1ThreadRecord[] = [];

    for (const sequence of calls) {
      const rows = source.all(
        `SELECT ${RECORD_COLUMNS} FROM records
         WHERE (sequence = ? AND kind = 'tool_called') OR (parent = ? AND kind = 'tool_result')`,
        sequence,
        sequence,
      );

      ofCalls.push(
        ...rows.map((row) => toRecord(row)),
        ...actions.outcomes.filter(
          (outcome) => pickCallSequence(outcome, actions.calls) === sequence,
        ),
      );
    }

    for (const record of [...inside, ...ofCalls]) {
      found.set(record.sequence, {
        ...record,
        callSequence: pickCallSequence(record, actions.calls),
      });
    }
  }

  return [...found.values()].toSorted((one, other) => one.sequence - other.sequence);
}

// The record of the call behind each action and each question about a call, by its ID.
interface Calls {
  readonly byAction: ReadonlyMap<string, number>;
  readonly byProposal: ReadonlyMap<string, number>;
}

interface ActionRecords {
  readonly calls: Calls;

  // What each action came to, and how each question that nobody approved closed.
  readonly outcomes: readonly V1ThreadRecord[];
}

const queuedPayload = z.object({ actionID: z.string(), callSequence: z.int() });
const proposedPayload = z.object({ proposalID: z.string(), callSequence: z.int() });
const CLOSED_KINDS = ['proposals.settled', 'policy.action_answered', 'policy.action_lapsed'];

// v1 wrote what a queued action came to in a record of its own. A call that you declined before v1
// queued it has no action, so only the end of its question tells.
function readActionRecords(source: V1Source): ActionRecords {
  const read = (kind: string) =>
    source
      .all(`SELECT ${RECORD_COLUMNS} FROM records WHERE kind = ? ORDER BY sequence`, kind)
      .map((row) => toRecord(row));

  const closed = CLOSED_KINDS.flatMap((kind) => read(kind)).flatMap((record) => {
    const reason = pickClosedReason(record);

    return reason === null
      ? []
      : [{ ...record, payload: { ...record.payload, status: 'failed', reason } }];
  });

  return {
    calls: {
      byAction: new Map(
        read('action.queued').flatMap((record): [string, number][] => {
          const queued = queuedPayload.safeParse(record.payload).data;

          return queued === undefined ? [] : [[queued.actionID, queued.callSequence]];
        }),
      ),
      byProposal: new Map(
        read('policy.action_proposed').flatMap((record): [string, number][] => {
          const proposed = proposedPayload.safeParse(record.payload).data;

          return proposed === undefined ? [] : [[proposed.proposalID, proposed.callSequence]];
        }),
      ),
    },
    outcomes: [...read('action.outcome'), ...closed],
  };
}

const closedPayload = z.union([
  z.object({ outcome: z.enum(['declined', 'lapsed', 'withdrawn']) }),
  z.object({ answer: z.literal('declined') }),
]);

// Why the question closed with no yes, or null for one that you approved.
function pickClosedReason(record: V1ThreadRecord): string | null {
  if (record.kind === 'policy.action_lapsed') {
    return 'lapsed';
  }

  const closed = closedPayload.safeParse(record.payload).data;

  if (closed === undefined) {
    return null;
  }

  return 'outcome' in closed ? closed.outcome : closed.answer;
}

function pickCallSequence(record: V1ThreadRecord, calls: Calls): number | null {
  const actionID = record.payload['actionID'];
  const proposalID = record.payload['proposalID'];

  return (
    match(record.kind)
      .with('tool_called', () => record.sequence)

      // A result that names no call stands for a tool use of its own.
      .with('tool_result', () => record.parent ?? record.sequence)
      .with('action.outcome', () =>
        typeof actionID === 'string' ? (calls.byAction.get(actionID) ?? null) : null,
      )
      .with('proposals.settled', 'policy.action_answered', 'policy.action_lapsed', () =>
        typeof proposalID === 'string' ? (calls.byProposal.get(proposalID) ?? null) : null,
      )
      .otherwise(() => null)
  );
}
