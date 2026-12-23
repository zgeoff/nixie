import { parseStored } from '@heynixie/events';
import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { ACTION_RULED, ACTION_SETTLED } from '../../act/constants.ts';
import { parseActionClear } from '../../act/parse-action-clear.ts';
import type { ActionClears } from '../../act/parse-action-clear.ts';
import { parseActionPayload } from '../../act/parse-action-payload.ts';
import { parseOrNull } from '../../act/parse-or-null.ts';
import { parseSummary } from '../../act/parse-summary.ts';
import type { EventEnvelope, PayloadRead } from '../../core-tier/types.ts';
import type { KernelContext, KernelReadTx } from '../../kernel-parts.ts';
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

  // The most actions a query reads in one call, and the most it opens in one batch.
  readonly scanMost: number;
  readonly scanBatch: number;
}

// Records in the order their results last changed, routine reads left out. A private summary reads
// only to the actor who asked. No table holds an action's words, so a query opens each sealed
// result in turn.
export async function readActivityPage(
  context: KernelContext,
  ktx: KernelReadTx,
  read: ActivityRead,
): Promise<ActivityPage> {
  const request = read.request;
  const limit = request.limit ?? ACTIVITY_LIMIT.default;

  const page: PageRequest =
    request.newestFirst === true
      ? { order: 'newest-first', beforeSeq: request.beforeSeq ?? null, limit }
      : { order: 'oldest-first', afterSeq: request.afterSeq ?? 0, limit };

  // A read with no query takes one row more than the limit, so the page knows whether another
  // follows. A query's scan says so with the seq it stopped at.
  const found =
    request.query === undefined
      ? { rows: await readActionRows(ktx, page, request, limit + 1), stoppedAtSeq: null }
      : await readMatchingRows(context, ktx, {
          page,
          filter: request,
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
    settledSeq: row.settled_seq ?? 0,
    record: buildActionRecord(toRecordFacts(row, parts)),
  }));

  return buildActivityPage(listed, page, found.stoppedAtSeq);
}

// Rows from the page's cursor, in the page's order.
function readActionRows(
  ktx: KernelReadTx,
  page: PageRequest,
  filter: ActivityRequest,
  most: number,
) {
  let listed = ktx.db
    .selectFrom('kernel_actions')
    .selectAll()
    .where('settled_seq', 'is not', null)
    .where('routine', '=', 0)
    .limit(most);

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

  if (page.order === 'oldest-first') {
    return listed.where('settled_seq', '>', page.afterSeq).orderBy('settled_seq', 'asc').execute();
  }

  const before =
    page.beforeSeq === null ? listed : listed.where('settled_seq', '<', page.beforeSeq);

  return before.orderBy('settled_seq', 'desc').execute();
}

type ActionRow = Awaited<ReturnType<typeof readActionRows>>[number];

interface MatchScan {
  readonly page: PageRequest;
  readonly filter: ActivityRequest;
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

        return { rows: matched, stoppedAtSeq: isMore ? (row.settled_seq ?? 0) : null };
      }
    }

    const last = batch.at(-1);

    if (listed.length <= most || last === undefined) {
      return { rows: matched, stoppedAtSeq: null };
    }

    const lastSeq = last.settled_seq ?? 0;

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
    state: row.state,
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
): Pick<ActionClears[typeof ACTION_SETTLED], 'sources' | 'earlierShortID'> {
  return envelope === undefined ? {} : parseActionClear(ACTION_SETTLED, envelope.clear);
}

function parseRulingReason(read: PayloadRead | undefined): StoredReason {
  return match(read)
    .with({ kind: 'present' }, (present) => {
      const reason = parseOrNull(() => parseActionPayload(ACTION_RULED, present.payload));

      return reason === null
        ? { kind: 'unreadable' as const }
        : { kind: 'present' as const, reason };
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
