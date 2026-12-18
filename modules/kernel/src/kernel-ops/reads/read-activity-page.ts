import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { EventEnvelope, PayloadRead, SubjectRef } from '../../core-tier/types.ts';
import type { KernelContext, KernelReadTx } from '../../kernel-parts.ts';
import type { ActionID, ActivityPage, ActivityRequest, SendID } from '../../types.ts';
import type { ActionRecordFacts, StoredReason } from '../decisions/build-action-record.ts';
import { buildActionRecord } from '../decisions/build-action-record.ts';
import { buildActivityPage } from '../decisions/build-activity-page.ts';
import type { PageRequest } from '../decisions/build-activity-page.ts';
import { ACTIVITY_LIMIT } from '../kernel-op-schemas.ts';

// Records in the order their results last changed, oldest or newest first, routine reads left out. Each record is read
// from the kernel's tables and the clear fields of its events, and a ruling's reason from its
// payload.
export async function readActivityPage(
  context: KernelContext,
  ktx: KernelReadTx,
  request: ActivityRequest,
): Promise<ActivityPage> {
  const limit = request.limit ?? ACTIVITY_LIMIT.default;

  const page: PageRequest =
    request.newestFirst === true
      ? { order: 'newest-first', beforeSeq: request.beforeSeq ?? null, limit }
      : { order: 'oldest-first', afterSeq: request.afterSeq ?? 0, limit };

  const rows = await readActionRows(ktx, page);

  if (rows.length === 0) {
    return buildActivityPage([], page);
  }

  const parts = await readPageParts(context, ktx, rows);

  const listed = rows.map((row) => ({
    settledSeq: row.settled_seq ?? 0,
    record: buildActionRecord(toRecordFacts(row, parts)),
  }));

  return buildActivityPage(listed, page);
}

// One row more than the limit, in the page's order, so the page knows whether another follows.
function readActionRows(ktx: KernelReadTx, page: PageRequest) {
  const listed = ktx.db
    .selectFrom('kernel_actions')
    .selectAll()
    .where('settled_seq', 'is not', null)
    .where('routine', '=', 0)
    .limit(page.limit + 1);

  if (page.order === 'oldest-first') {
    return listed.where('settled_seq', '>', page.afterSeq).orderBy('settled_seq', 'asc').execute();
  }

  const before =
    page.beforeSeq === null ? listed : listed.where('settled_seq', '<', page.beforeSeq);

  return before.orderBy('settled_seq', 'desc').execute();
}

type ActionRow = Awaited<ReturnType<typeof readActionRows>>[number];

type RulingRow = Awaited<ReturnType<typeof readRulingRows>>[number];

type ReadRow = Awaited<ReturnType<typeof readReadRows>>[number];

type SendRow = Awaited<ReturnType<typeof readSendRows>>[number];

// What the page's records hold beside their own rows, each under its action ID or its event ID.
interface PageParts {
  readonly rulings: ReadonlyMap<string, readonly RulingRow[]>;
  readonly reasons: ReadonlyMap<string, PayloadRead>;
  readonly reads: ReadonlyMap<string, readonly ReadRow[]>;
  readonly settled: ReadonlyMap<string, EventEnvelope>;
  readonly sends: ReadonlyMap<string, readonly SendRow[]>;
}

// A page holds at most a few hundred actions, so their IDs fit in one statement.
async function readPageParts(
  context: KernelContext,
  ktx: KernelReadTx,
  rows: readonly ActionRow[],
): Promise<PageParts> {
  const actionIDs = rows.map((row) => row.action_id);
  const settledIDs = rows.map((row) => row.settled_event_id).filter((id) => id !== null);

  const rulings = await readRulingRows(ktx, actionIDs);

  const reasons = await context.log.readPayloads(
    ktx.tx,
    rulings.map((ruling) => ruling.event_id),
  );

  const reads = await readReadRows(ktx, actionIDs);
  const settled = await context.log.readEnvelopes(ktx.tx, settledIDs);
  const sends = await readSendRows(ktx, actionIDs);

  return {
    rulings: Map.groupBy(rulings, (row) => row.action_id),
    reasons,
    reads: Map.groupBy(reads, (row) => row.action_id),
    settled,
    sends: Map.groupBy(sends, (row) => row.action_id),
  };
}

function readRulingRows(ktx: KernelReadTx, actionIDs: readonly string[]) {
  return ktx.db
    .selectFrom('kernel_rulings')
    .selectAll()
    .where('action_id', 'in', actionIDs)
    .orderBy('action_id')
    .orderBy('position')
    .execute();
}

function readReadRows(ktx: KernelReadTx, actionIDs: readonly string[]) {
  return ktx.db
    .selectFrom('kernel_action_reads')
    .select(['action_id', 'subject_type', 'subject_id'])
    .where('action_id', 'in', actionIDs)
    .orderBy('action_id')
    .orderBy('subject_type')
    .orderBy('subject_id')
    .execute();
}

function readSendRows(ktx: KernelReadTx, actionIDs: readonly string[]) {
  return ktx.db
    .selectFrom('kernel_sends')
    .select(['action_id', 'send_id', 'state'])
    .where('action_id', 'in', actionIDs)
    .orderBy('action_id')
    .orderBy('send_id')
    .execute();
}

const SUBJECTS = z.array(z.object({ type: z.string(), id: z.string() }));

function toRecordFacts(row: ActionRow, parts: PageParts): ActionRecordFacts {
  const rulings = parts.rulings.get(row.action_id) ?? [];
  const reads = parts.reads.get(row.action_id) ?? [];
  const sends = parts.sends.get(row.action_id) ?? [];

  return {
    actionID: toTagged<ActionID>(row.action_id),
    shortID: row.short_id,
    operation: row.operation,
    actorID: row.actor_id,
    cause: SUBJECTS.parse(JSON.parse(row.cause)),
    askedAtMs: row.asked_at_ms,
    state: row.state,
    journal:
      row.tool_use_id === null || row.journal_operation === null || row.journal_count === null
        ? null
        : {
            toolUseID: row.tool_use_id,
            operation: row.journal_operation,
            count: row.journal_count,
          },
    rulings: rulings.map((ruling) => ({
      check: ruling.check,
      phase: ruling.phase,
      ruling: ruling.ruling,
      atMs: ruling.at_ms,
      reason: parseRulingReason(parts.reasons.get(ruling.event_id)),
    })),
    reads: reads.map((read) => ({ type: read.subject_type, id: read.subject_id })),
    sources:
      row.settled_event_id === null
        ? null
        : parseSettledSources(parts.settled.get(row.settled_event_id)),
    sends: sends.map((send) => ({ sendID: toTagged<SendID>(send.send_id), state: send.state })),
  };
}

const CREDIT = z.object({
  item: z.object({ type: z.string(), id: z.string() }),
  version: z.number(),
});

const STORED_REASON = z.object({ text: z.string(), credits: z.array(CREDIT) });

function parseRulingReason(read: PayloadRead | undefined): StoredReason {
  return match(read)
    .with({ kind: 'present' }, (present) => {
      const parsed = STORED_REASON.safeParse(present.payload);

      return parsed.success
        ? { kind: 'present' as const, reason: parsed.data }
        : { kind: 'unreadable' as const };
    })
    .with({ kind: 'erased' }, () => ({ kind: 'erased' as const }))
    .otherwise(() => ({ kind: 'unreadable' as const }));
}

const SETTLED_SOURCES = z.object({ sources: SUBJECTS.optional() });

function parseSettledSources(envelope: EventEnvelope | undefined): SubjectRef[] | null {
  return envelope === undefined ? null : (SETTLED_SOURCES.parse(envelope.clear).sources ?? null);
}
