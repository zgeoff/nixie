import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { SubjectRef } from '../../core-tier/types.ts';
import type { KernelContext, KernelReadTx } from '../../kernel-parts.ts';
import type { ActionID, ActivityPage, ActivityRequest, SendID } from '../../types.ts';
import type {
  ActionRecordFacts,
  RulingFact,
  StoredReason,
} from '../decisions/build-action-record.ts';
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
  readerID: string,
): Promise<ActivityPage> {
  const limit = request.limit ?? ACTIVITY_LIMIT.default;

  const page: PageRequest =
    request.newestFirst === true
      ? { order: 'newest-first', beforeSeq: request.beforeSeq ?? null, limit }
      : { order: 'oldest-first', afterSeq: request.afterSeq ?? 0, limit };

  const rows = await readActionRows(ktx, page, request);

  const listed = [];

  for (const row of rows) {
    const facts = await readRecordFacts(context, ktx, row, readerID);

    listed.push({ settledSeq: row.settled_seq ?? 0, record: buildActionRecord(facts) });
  }

  return buildActivityPage(listed, page);
}

// One row more than the limit, in the page's order, so the page knows whether another follows.
function readActionRows(ktx: KernelReadTx, page: PageRequest, filter: ActivityRequest) {
  let listed = ktx.db
    .selectFrom('kernel_actions')
    .selectAll()
    .where('settled_seq', 'is not', null)
    .where('routine', '=', 0)
    .limit(page.limit + 1);

  if (filter.fromMs !== undefined) {
    listed = listed.where('asked_at_ms', '>=', filter.fromMs);
  }

  if (filter.toMs !== undefined) {
    listed = listed.where('asked_at_ms', '<', filter.toMs);
  }

  const about = filter.about;

  if (about !== undefined) {
    listed = listed.where((eb) =>
      eb.or(
        (['kernel_action_causes', 'kernel_action_sources'] as const).map((table) =>
          eb(
            'action_id',
            'in',
            ktx.db
              .selectFrom(table)
              .select('action_id')
              .where('subject_type', '=', about.type)
              .where('subject_id', '=', about.id),
          ),
        ),
      ),
    );
  }

  if (page.order === 'oldest-first') {
    return listed.where('settled_seq', '>', page.afterSeq).orderBy('settled_seq', 'asc').execute();
  }

  const before =
    page.beforeSeq === null ? listed : listed.where('settled_seq', '<', page.beforeSeq);

  return before.orderBy('settled_seq', 'desc').execute();
}

type ActionRow = Awaited<ReturnType<typeof readActionRows>>[number];

const SUBJECTS = z.array(z.object({ type: z.string(), id: z.string() }));

async function readRecordFacts(
  context: KernelContext,
  ktx: KernelReadTx,
  row: ActionRow,
  readerID: string,
): Promise<ActionRecordFacts> {
  const actionID = toTagged<ActionID>(row.action_id);

  return {
    actionID,
    shortID: row.short_id,
    operation: row.operation,
    account:
      row.is_account_private === 1 && row.actor_id !== readerID
        ? null
        : await readAccount(context, ktx, row.described_event_id),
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
    rulings: await readRulingFacts(context, ktx, actionID),
    reads: await readActionReads(ktx, actionID),
    sources: await readSettledSources(context, ktx, row.settled_event_id),
    sends: await readActionSends(ktx, actionID),
  };
}

const ACCOUNT_FIELD = z.object({ label: z.string(), value: z.string() });
const ACCOUNT = z.object({ sentence: z.string(), fields: z.array(ACCOUNT_FIELD) });

async function readAccount(
  context: KernelContext,
  ktx: KernelReadTx,
  eventID: string | null,
): Promise<ActionRecordFacts['account']> {
  const read = eventID === null ? null : await context.log.readPayload(ktx.tx, eventID);

  return read?.kind === 'present' ? (ACCOUNT.safeParse(read.payload).data ?? null) : null;
}

async function readRulingFacts(
  context: KernelContext,
  ktx: KernelReadTx,
  actionID: ActionID,
): Promise<RulingFact[]> {
  const rows = await ktx.db
    .selectFrom('kernel_rulings')
    .selectAll()
    .where('action_id', '=', actionID)
    .orderBy('position')
    .execute();

  const facts: RulingFact[] = [];

  for (const row of rows) {
    facts.push({
      check: row.check,
      phase: row.phase,
      ruling: row.ruling,
      atMs: row.at_ms,
      reason: await readRulingReason(context, ktx, row.event_id),
    });
  }

  return facts;
}

const CREDIT = z.object({
  item: z.object({ type: z.string(), id: z.string() }),
  version: z.number(),
});

const STORED_REASON = z.object({ text: z.string(), credits: z.array(CREDIT) });

async function readRulingReason(
  context: KernelContext,
  ktx: KernelReadTx,
  eventID: string,
): Promise<StoredReason> {
  const read = await context.log.readPayload(ktx.tx, eventID);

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

async function readActionReads(ktx: KernelReadTx, actionID: ActionID): Promise<SubjectRef[]> {
  const rows = await ktx.db
    .selectFrom('kernel_action_reads')
    .select(['subject_type', 'subject_id'])
    .where('action_id', '=', actionID)
    .orderBy('subject_type')
    .orderBy('subject_id')
    .execute();

  return rows.map((row) => ({ type: row.subject_type, id: row.subject_id }));
}

const SETTLED_SOURCES = z.object({ sources: SUBJECTS.optional() });

async function readSettledSources(
  context: KernelContext,
  ktx: KernelReadTx,
  eventID: string | null,
): Promise<SubjectRef[] | null> {
  const envelope = eventID === null ? null : await context.log.readEnvelope(ktx.tx, eventID);

  return envelope === null ? null : (SETTLED_SOURCES.parse(envelope.clear).sources ?? null);
}

async function readActionSends(ktx: KernelReadTx, actionID: ActionID) {
  const rows = await ktx.db
    .selectFrom('kernel_sends')
    .select(['send_id', 'state'])
    .where('action_id', '=', actionID)
    .orderBy('send_id')
    .execute();

  return rows.map((row) => ({ sendID: toTagged<SendID>(row.send_id), state: row.state }));
}
