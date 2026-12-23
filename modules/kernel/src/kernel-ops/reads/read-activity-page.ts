import { parseStored } from '@heynixie/events';
import { toTagged } from '@zgeoff/std';
import { expressionBuilder, sql } from 'kysely';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { ACTION_SETTLED, ACTION_SETTLED_CLEAR } from '../../act/constants.ts';
import { parseSummary } from '../../act/parse-summary.ts';
import type { EventEnvelope, PayloadRead } from '../../core-tier/types.ts';
import type { KernelContext, KernelReadTx } from '../../kernel-parts.ts';
import type { KernelTables } from '../../schema/kernel-tables.ts';
import { sendClearSchemas } from '../../sends/sends-projection.ts';
import type { ActionID, ActivityPage, ActivityRequest, SendID } from '../../types.ts';
import type { ActionRecordFacts, StoredReason } from '../decisions/build-action-record.ts';
import { buildActionRecord } from '../decisions/build-action-record.ts';
import { buildActivityPage } from '../decisions/build-activity-page.ts';
import type { PageRequest } from '../decisions/build-activity-page.ts';
import { collectActionText } from '../decisions/collect-action-text.ts';
import { hasEveryWord } from '../decisions/has-every-word.ts';
import { parseQueryWords } from '../decisions/parse-query-words.ts';
import { ACTIVITY_LIMIT } from '../kernel-op-schemas.ts';

export interface ActivityRead {
  readonly request: ActivityRequest;
  readonly readerID: string;

  // The action that reads, which never lists itself as open.
  readonly readingID: ActionID;

  // The most actions a query reads in one call, and the most it opens in one batch.
  readonly scanMost: number;
  readonly scanBatch: number;
}

interface RowFilter extends ActivityRequest {
  readonly readingID: ActionID;

  // The log's head as nixie started. An action that nothing settled by then was cut by a crash.
  readonly startedAtSeq: number;
}

// Records in the order their results last changed, with a routine read only when asked for by its ID.
// A private summary reads only to the actor who asked. No table holds an action's words, so a query
// opens each sealed result in turn.
export async function readActivityPage(
  context: KernelContext,
  ktx: KernelReadTx,
  read: ActivityRead,
): Promise<ActivityPage> {
  const request = read.request;
  const limit = request.limit ?? ACTIVITY_LIMIT.default;

  const filter: RowFilter = {
    ...request,
    readingID: read.readingID,
    startedAtSeq: context.startedAt.seq,
  };

  const page: PageRequest =
    request.newestFirst === true
      ? { order: 'newest-first', beforeSeq: request.beforeSeq ?? null, limit }
      : { order: 'oldest-first', afterSeq: request.afterSeq ?? 0, limit };

  // A read with no query takes one row more than the limit, so the page knows whether another
  // follows. A query's scan says so with the seq it stopped at.
  const found =
    request.query === undefined
      ? { rows: await readActionRows(ktx, page, filter, limit + 1), stoppedAtSeq: null }
      : await readMatchingRows(context, ktx, {
          page,
          filter,
          words: parseQueryWords(request.query),
          readerID: read.readerID,
          scanMost: read.scanMost,
          scanBatch: read.scanBatch,
        });

  if (found.rows.length === 0) {
    return buildActivityPage([], page, found.stoppedAtSeq);
  }

  const parts = await readPageParts(context, ktx, found.rows, read.readerID);

  const listed = found.rows.map((row) => ({
    settledSeq: toSeq(row),
    record: buildActionRecord(toRecordFacts(row, parts)),
  }));

  return buildActivityPage(listed, page, found.stoppedAtSeq);
}

const OPEN_STATES = ['asked', 'sending'] as const;
const PENDING_SENDS = ['queued', 'waiting-answer', 'attempting', 'working'] as const;

// Rows from the page's cursor, in the page's order.
function readActionRows(ktx: KernelReadTx, page: PageRequest, filter: RowFilter, most: number) {
  const actionID = filter.actionID;
  let listed = ktx.db.selectFrom('kernel_actions').selectAll().limit(most);

  if (actionID !== undefined) {
    return listed.where('action_id', '=', actionID).execute();
  }

  listed = listed.where('routine', '=', 0);

  // An action whose send ended unknown is still open while its card waits on you, and so is one whose
  // send you had tried again.
  listed =
    filter.state === undefined
      ? listed.where('settled_seq', 'is not', null)
      : listed
          .where('action_id', '!=', filter.readingID)
          .where('action_id', 'in', selectOpenIDs(ktx, filter.startedAtSeq));

  if (filter.fromMs !== undefined) {
    listed = listed.where('asked_at_ms', '>=', filter.fromMs);
  }

  if (filter.toMs !== undefined) {
    listed = listed.where('asked_at_ms', '<', filter.toMs);
  }

  const about = filter.about;

  // The actions done for the subject, and those that read or drew on it.
  if (about !== undefined) {
    listed = listed.where((eb) =>
      eb.or(
        (['kernel_action_causes', 'kernel_action_reads', 'kernel_action_sources'] as const).map(
          (table) =>
            eb(
              'action_id',
              'in',
              eb
                .selectFrom(table)
                .select('action_id')
                .where('subject_type', '=', about.type)
                .where('subject_id', '=', about.id),
            ),
        ),
      ),
    );
  }

  // Only an open read orders by a value that no index holds, because few actions are open.
  const orderedBy =
    filter.state === undefined
      ? sql.ref<number>('settled_seq')
      : expressionBuilder<KernelTables, 'kernel_actions'>().fn.coalesce(
          'settled_seq',
          'started_seq',
        );

  if (page.order === 'oldest-first') {
    return listed.where(orderedBy, '>', page.afterSeq).orderBy(orderedBy, 'asc').execute();
  }

  const before = page.beforeSeq === null ? listed : listed.where(orderedBy, '<', page.beforeSeq);

  return before.orderBy(orderedBy, 'desc').execute();
}

// Each part finds its few rows by an index, so an open read never walks the history.
function selectOpenIDs(ktx: KernelReadTx, startedAtSeq: number) {
  return ktx.db
    .selectFrom('kernel_actions')
    .select('action_id')
    .where('state', 'in', OPEN_STATES)
    .unionAll(
      ktx.db
        .selectFrom('kernel_actions')
        .select('action_id')
        .where('state', '=', 'preparing')
        .where('started_seq', '>', startedAtSeq),
    )
    .unionAll(
      ktx.db.selectFrom('kernel_sends').select('action_id').where('state', 'in', PENDING_SENDS),
    )
    .unionAll(
      ktx.db.selectFrom('kernel_questions').select('action_id').where('state', '=', 'open'),
    );
}

type ActionRow = Awaited<ReturnType<typeof readActionRows>>[number];

interface MatchScan {
  readonly page: PageRequest;
  readonly filter: RowFilter;
  readonly words: readonly string[];
  readonly readerID: string;
  readonly scanMost: number;
  readonly scanBatch: number;
}

interface MatchedRows {
  readonly rows: readonly ActionRow[];

  // The seq of the last action read when the scan stopped with more actions left to read, or null
  // when it read to the end.
  readonly stoppedAtSeq: number | null;
}

// Reads batches in the page's order and keeps the rows whose words match, until the page holds limit
// matches, the scan reaches the end, or it has read scanMost actions. Each batch reads one row past
// those it opens, so the scan knows whether another action follows without opening it.
async function readMatchingRows(
  context: KernelContext,
  ktx: KernelReadTx,
  scan: MatchScan,
): Promise<MatchedRows> {
  const matched: ActionRow[] = [];
  let page = scan.page;
  let scanned = 0;

  for (;;) {
    const most = Math.min(scan.scanBatch, scan.scanMost - scanned);

    const listed = await readActionRows(ktx, page, scan.filter, most + 1);

    const batch = listed.slice(0, most);

    const texts = await readActionTexts(context, ktx, batch, scan.readerID);

    for (const [index, row] of batch.entries()) {
      scanned += 1;

      if (hasEveryWord(texts.get(row.action_id) ?? [], scan.words)) {
        matched.push(row);
      }

      if (matched.length === scan.page.limit) {
        const isMore = index < listed.length - 1;

        return { rows: matched, stoppedAtSeq: isMore ? toSeq(row) : null };
      }
    }

    const last = batch.at(-1);

    if (listed.length <= most || last === undefined) {
      return { rows: matched, stoppedAtSeq: null };
    }

    const lastSeq = toSeq(last);

    if (scanned >= scan.scanMost) {
      return { rows: matched, stoppedAtSeq: lastSeq };
    }

    page =
      page.order === 'oldest-first'
        ? { ...page, afterSeq: lastSeq }
        : { ...page, beforeSeq: lastSeq };
  }
}

// The words of each action in the batch, under its action ID. A result the log no longer holds,
// and a summary this reader may not see, stay unopened.
async function readActionTexts(
  context: KernelContext,
  ktx: KernelReadTx,
  rows: readonly ActionRow[],
  readerID: string,
): Promise<ReadonlyMap<string, readonly string[]>> {
  const settledIDs = rows
    .filter((row) => row.holds_result === 1)
    .map((row) => row.settled_event_id)
    .filter((id) => id !== null);

  const describedIDs = rows
    .filter((row) => row.is_summary_private === 0 || row.actor_id === readerID)
    .map((row) => row.described_event_id)
    .filter((id) => id !== null);

  const settled = await context.log.readPayloads(ktx.tx, settledIDs);
  const described = await context.log.readPayloads(ktx.tx, describedIDs);

  return new Map(
    rows.map((row) => [
      row.action_id,
      collectActionText({
        settled:
          row.holds_result === 1 && row.settled_event_id !== null
            ? (settled.get(row.settled_event_id) ?? null)
            : null,
        described:
          row.described_event_id === null ? null : (described.get(row.described_event_id) ?? null),
        isSummaryPrivate: row.is_summary_private === 1,
        mayBePrivate: isMaybePrivate(context, row.operation),
        isAsker: row.actor_id === readerID,
      }),
    ]),
  );
}

// An operation the distribution no longer installs can't say, so it counts as one that may.
function isMaybePrivate(context: KernelContext, operation: string): boolean {
  const installed = context.operations.get(operation);

  return installed === undefined || installed.operation.isPrivate !== undefined;
}

function toSeq(row: Pick<ActionRow, 'settled_seq' | 'started_seq'>): number {
  return row.settled_seq ?? row.started_seq;
}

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
  readonly outcomes: ReadonlyMap<string, EventEnvelope>;
  readonly summaries: ReadonlyMap<string, PayloadRead>;

  // The actions with a card that still waits.
  readonly waiting: ReadonlySet<string>;
}

// A page holds at most a few hundred actions, so their IDs fit in one statement.
async function readPageParts(
  context: KernelContext,
  ktx: KernelReadTx,
  rows: readonly ActionRow[],
  readerID: string,
): Promise<PageParts> {
  const actionIDs = rows.map((row) => row.action_id);
  const settledIDs = rows.map((row) => row.settled_event_id).filter((id) => id !== null);

  const describedIDs = rows
    .filter((row) => row.is_summary_private === 0 || row.actor_id === readerID)
    .map((row) => row.described_event_id)
    .filter((id) => id !== null);

  const rulings = await readRulingRows(ktx, actionIDs);

  const reasons = await context.log.readPayloads(
    ktx.tx,
    rulings.map((ruling) => ruling.event_id),
  );

  const reads = await readReadRows(ktx, actionIDs);
  const settled = await context.log.readEnvelopes(ktx.tx, settledIDs);
  const sends = await readSendRows(ktx, actionIDs);

  const outcomes = await context.log.readEnvelopes(
    ktx.tx,
    sends.map((send) => send.outcome_event_id).filter((id) => id !== null),
  );

  const summaries = await context.log.readPayloads(ktx.tx, describedIDs);

  return {
    rulings: Map.groupBy(rulings, (row) => row.action_id),
    reasons,
    reads: Map.groupBy(reads, (row) => row.action_id),
    settled,
    sends: Map.groupBy(sends, (row) => row.action_id),
    outcomes,
    summaries,
    waiting: await readWaiting(ktx, actionIDs),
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
    .select(['action_id', 'send_id', 'state', 'outcome_event_id'])
    .where('action_id', 'in', actionIDs)
    .orderBy('action_id')
    .orderBy('send_id')
    .execute();
}

async function readWaiting(
  ktx: KernelReadTx,
  actionIDs: readonly string[],
): Promise<ReadonlySet<string>> {
  const rows = await ktx.db
    .selectFrom('kernel_questions')
    .select('action_id')
    .where('action_id', 'in', actionIDs)
    .where('state', '=', 'open')
    .execute();

  return new Set(rows.map((row) => row.action_id));
}

const SUBJECTS = z.array(z.object({ type: z.string(), id: z.string() }));

function toRecordFacts(row: ActionRow, parts: PageParts): ActionRecordFacts {
  const rulings = parts.rulings.get(row.action_id) ?? [];
  const reads = parts.reads.get(row.action_id) ?? [];
  const sends = parts.sends.get(row.action_id) ?? [];

  const settledEnvelope =
    row.settled_event_id === null ? undefined : parts.settled.get(row.settled_event_id);

  const settled = parseSettledClear(settledEnvelope);

  return {
    actionID: toTagged<ActionID>(row.action_id),
    shortID: row.short_id,
    operation: row.operation,
    summary:
      row.described_event_id === null
        ? null
        : parseSummary(parts.summaries.get(row.described_event_id)),
    actorID: row.actor_id,
    cause: SUBJECTS.parse(JSON.parse(row.cause)),
    askedAtMs: row.asked_at_ms,

    // An approval closes the card before the action's prepare runs, and settles the action after it.
    state: row.state === 'asked' && !parts.waiting.has(row.action_id) ? 'preparing' : row.state,
    rulings: rulings.map((ruling) => ({
      check: ruling.check,
      phase: ruling.phase,
      ruling: ruling.ruling,
      atMs: ruling.at_ms,
      reason: parseRulingReason(parts.reasons.get(ruling.event_id)),
    })),
    reads: reads.map((read) => ({ type: read.subject_type, id: read.subject_id })),
    sources: settled.sources ?? null,
    earlierShortID: settled.earlierShortID ?? null,
    sends: sends.map((send) => {
      const marks = parseOutcomeMarks(parts.outcomes.get(send.outcome_event_id ?? ''));

      return {
        sendID: toTagged<SendID>(send.send_id),
        state: send.state,
        mayHaveGone: marks.mayHaveGone,
        tooLate: marks.tooLate,
      };
    }),
  };
}

function parseSettledClear(
  envelope: EventEnvelope | undefined,
): Pick<z.infer<typeof ACTION_SETTLED_CLEAR>, 'sources' | 'earlierShortID'> {
  return envelope === undefined
    ? {}
    : parseStored(ACTION_SETTLED, ACTION_SETTLED_CLEAR, envelope.clear);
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

function parseOutcomeMarks(
  outcome: EventEnvelope | undefined,
): Pick<ActionRecordFacts['sends'][number], 'mayHaveGone' | 'tooLate'> {
  if (outcome === undefined) {
    return { mayHaveGone: false, tooLate: false };
  }

  const clear = parseStored(
    'kernel.send-outcome',
    sendClearSchemas['kernel.send-outcome'],
    outcome.clear,
  );

  return { mayHaveGone: clear.mayHaveGone === true, tooLate: clear.tooLate === true };
}
