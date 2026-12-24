import type { FailureKind, SentTo } from '../../types.ts';
import type {
  LoopRecord,
  OpeningReason,
  RenewalReason,
  RequestPurpose,
  ToolUseRef,
} from '../state/types.ts';
import type { LoopSettings } from '../types.ts';
import { collectUnmatchedInputs } from './collect-unmatched-inputs.ts';
import { findContextTokens } from './find-context-tokens.ts';
import { findHeadsUp } from './find-heads-up.ts';
import { findUnaskedChange } from './find-unasked-change.ts';
import { isSandboxFailure } from './is-sandbox-failure.ts';
import { pickOpening } from './pick-opening.ts';
import type { OpeningFacts } from './pick-opening.ts';

export type FailureReason =
  | { readonly kind: 'model'; readonly error: FailureKind }
  | { readonly kind: 'unanswered'; readonly count: number }

  // contextWindow: the window of the model that refused the request, which may not be the thread's now.
  | { readonly kind: 'overflow-after-rebuild'; readonly contextWindow: number };

// silent: a tool use ended the turn with nothing sent.
export type TurnEnd =
  | { readonly outcome: 'finished'; readonly silent?: true }
  | { readonly outcome: 'interrupted' }
  | { readonly outcome: 'limit' }
  | { readonly outcome: 'failed'; readonly reason: FailureReason };

// What stops a turn before its next request: the owner's interrupt, or the thread's limit.
export type TurnStop = 'interrupt' | 'limit';

// What one round of work does next on a thread, read from its records alone.
export type Step =
  | { readonly kind: 'idle' }
  | {
      readonly kind: 'close-request';
      readonly turnID: string;
      readonly requestID: string;
      readonly purpose: RequestPurpose;
      readonly startedAtMs: number;
      readonly startedSeq: number;
      readonly sentTo: SentTo;
    }
  | { readonly kind: 'wait'; readonly untilMs: number }

  // A start was recorded and no result. stop says why the turn ends before its next request, and is
  // left out while it goes on.
  | {
      readonly kind: 'end-tool-use';
      readonly turnID: string;
      readonly ref: ToolUseRef;
      readonly stop?: TurnStop;
    }
  | {
      readonly kind: 'skip-tool-use';
      readonly turnID: string;
      readonly ref: ToolUseRef;
      readonly reason: TurnStop;
    }
  | { readonly kind: 'tool-use'; readonly turnID: string; readonly ref: ToolUseRef }
  | { readonly kind: 'open'; readonly turnID: string; readonly reason: OpeningReason }
  | { readonly kind: 'context'; readonly turnID: string }

  // The tools of the request's answer have all ended, and changed something.
  | { readonly kind: 'change-context'; readonly turnID: string; readonly requestID: string }
  | { readonly kind: 'compact'; readonly turnID: string; readonly contextTokens: number | null }
  | { readonly kind: 'renew'; readonly turnID: string; readonly reason: RenewalReason }
  | { readonly kind: 'heads-up'; readonly turnID: string; readonly tokensLeft: number }
  | { readonly kind: 'request'; readonly turnID: string; readonly cutBy: string | null }
  | { readonly kind: 'end-turn'; readonly turnID: string; readonly end: TurnEnd };

export interface StepFacts extends OpeningFacts {
  readonly settings: Pick<
    LoopSettings,
    | 'contextWindow'
    | 'compactionThreshold'
    | 'headsUp'
    | 'unansweredLimit'
    | 'retryDelayMs'
    | 'maxRetryDelayMs'
    | 'minRecheckMs'
  >;

  // Whether any context reader is wired, so the turn reads context for its messages before a request.
  readonly hasContext: boolean;

  // The thread is there for good, as v1's conversation was. It is warned before compaction, and it
  // retries a passing failure with no limit. A thread that works for a run is told of no compaction,
  // and each of its failed requests counts toward the limit, as a v1 task's did.
  readonly isLasting: boolean;

  // The newest message that waits behind the open turn, or null. On a lasting thread it cuts one
  // retry's wait short, as a message to v1's conversation did, and never a second.
  readonly newMessageID: string | null;

  // How many requests a turn may send, or null for no limit.
  readonly requestLimit: number | null;

  // The run the thread works for now, or null; a turn opened under another one stops, so a run's work
  // never joins a turn that isn't its own.
  readonly scopeID: string | null;

  readonly nowMs: number;
}

// Takes every record of one thread in seq order. Work recovers what killed work left before it
// sends anything new: an open request ends as interrupted, and a tool use with an intent and no
// result ends as unknown and is never sent again.
export function pickStep(records: readonly LoopRecord[], facts: StepFacts): Step {
  const turn = collectOpenTurn(records);

  if (turn === null) {
    return { kind: 'idle' };
  }

  const turnID = turn.turnID;
  const turnRecords = turn.records;
  const open = findOpenRequest(turnRecords);

  if (open !== null) {
    return { kind: 'close-request', turnID, ...open };
  }

  const round = pickRoundStep(turnRecords, turnID);

  // A stop closes every tool use the round left unanswered first: a provider refuses a transcript
  // with a tool use that has no result, and that would fail every later turn.
  const stop = findTurnStop(turnRecords, turnID, facts);
  const refusal = pickRefusalEnd(records, turnRecords, turnID, facts);

  // A refusal for size that also reaches the limit says why the turn failed, and the thread's own
  // notice says that it reached its limit.
  if (stop === 'interrupt' || (stop === 'limit' && refusal === null)) {
    const outcome = stop === 'interrupt' ? 'interrupted' : 'limit';

    if (round?.kind === 'tool-use') {
      return { kind: 'skip-tool-use', turnID, ref: round.ref, reason: stop };
    }

    return round?.kind === 'end-tool-use'
      ? { ...round, stop }
      : (round ?? { kind: 'end-turn', turnID, end: { outcome } });
  }

  if (round !== null) {
    return round;
  }

  return pickRequestStep(records, turnRecords, turnID, facts);
}

export interface OpenTurn {
  readonly turnID: string;
  readonly records: readonly LoopRecord[];
}

// A turn is open from its first input until its turn-ended.
export function collectOpenTurn(records: readonly LoopRecord[]): OpenTurn | null {
  const lastEnd = records.findLast((record) => record.kind === 'turn-ended');
  const after = records.filter((record) => lastEnd === undefined || record.seq > lastEnd.seq);
  const first = after.find((record) => record.kind === 'input');

  if (first === undefined || first.kind !== 'input') {
    return null;
  }

  return { turnID: first.turnID, records: after };
}

type OpenRequest = Omit<Extract<Step, { readonly kind: 'close-request' }>, 'kind' | 'turnID'>;

function findOpenRequest(records: readonly LoopRecord[]): OpenRequest | null {
  const started = records.findLast((record) => record.kind === 'request-started');

  if (started === undefined || started.kind !== 'request-started') {
    return null;
  }

  const isClosed = records.some(
    (record) =>
      (record.kind === 'message' ||
        record.kind === 'request-ended' ||
        record.kind === 'compacted') &&
      record.requestID === started.requestID,
  );

  if (isClosed) {
    return null;
  }

  const choice = started.choice;

  return {
    requestID: started.requestID,
    purpose: started.purpose,
    startedAtMs: started.atMs,
    startedSeq: started.seq,
    sentTo: { provider: choice.provider, model: choice.model },
  };
}

// The newest answer's tool uses, each answered before the next request goes.
function pickRoundStep(records: readonly LoopRecord[], turnID: string): Step | null {
  const index = records.findLastIndex((record) => record.kind === 'message');
  const message = records[index];

  if (message === undefined || message.kind !== 'message') {
    return null;
  }

  const later = records.slice(index + 1);

  if (later.some((record) => record.kind === 'request-started')) {
    return null;
  }

  if (message.stop !== 'tool_uses') {
    return { kind: 'end-turn', turnID, end: { outcome: 'finished' } };
  }

  for (const ref of message.toolUses) {
    const ended = later.findLast(
      (record) => record.kind === 'tool-use-ended' && record.toolUseID === ref.id,
    );

    if (ended !== undefined && ended.kind === 'tool-use-ended' && ended.outcome !== 'stopped') {
      continue;
    }

    // A stop of the host has no result to keep, so the tool use ends as one that a crash cut does.
    const isStarted =
      ended !== undefined ||
      later.some((record) => record.kind === 'tool-use-started' && record.toolUseID === ref.id);

    return { kind: isStarted ? 'end-tool-use' : 'tool-use', turnID, ref };
  }

  const endsTurn = later.some((record) => record.kind === 'tool-use-ended' && record.endsTurn);

  return endsTurn ? { kind: 'end-turn', turnID, end: { outcome: 'finished', silent: true } } : null;
}

// An interrupt wins over a limit, so the owner sees the turn end as they asked. A turn whose
// thread now lists another scope, such as a task's next run, stops as interrupted too.
function findTurnStop(
  records: readonly LoopRecord[],
  turnID: string,
  facts: StepFacts,
): TurnStop | null {
  const opening = records.find((record) => record.kind === 'input');
  const openedScopeID = opening?.kind === 'input' ? (opening.scopeID ?? null) : null;
  const isOtherScope = openedScopeID !== facts.scopeID;

  if (
    isOtherScope ||
    records.some((record) => record.kind === 'interrupt' && record.turnID === turnID)
  ) {
    return 'interrupt';
  }

  return records.some((record) => record.kind === 'limited' && record.turnID === turnID)
    ? 'limit'
    : null;
}

// The end of a turn whose rebuilt transcript was refused for its size too, or null. A forget may have
// taken the oversized record, so its rebuild goes first and the request again.
function pickRefusalEnd(
  records: readonly LoopRecord[],
  turn: readonly LoopRecord[],
  turnID: string,
  facts: StepFacts,
): Step | null {
  if (pickOverflow(turn) !== 'final' || pickRenewalReason(records) !== null) {
    return null;
  }

  const refused = turn.findLast((record) => record.kind === 'request-started');

  return failTurn(turnID, {
    kind: 'overflow-after-rebuild',
    contextWindow:
      refused?.kind === 'request-started' ? refused.contextWindow : facts.settings.contextWindow,
  });
}

// rebuild: the model refused the newest request for its size. final: that request was also the first
// one, cuts aside, on a transcript that a refusal for size rebuilt, as v1 judged it. The turn's
// requests before its newest rebuild or summary went out on another transcript.
function pickOverflow(turn: readonly LoopRecord[]): 'rebuild' | 'final' | null {
  const index = turn.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const opening = turn[index];

  // An interrupt or a restart cuts a request with no error, so a cut one is left out.
  const sent = turn
    .slice(index + 1)
    .filter(
      (record) =>
        record.kind === 'message' ||
        (record.kind === 'request-ended' && !isFailedCompaction(record) && record.error !== null),
    );

  const newest = sent.at(-1);

  if (newest?.kind !== 'request-ended' || newest.error !== 'overflow') {
    return null;
  }

  const isRebuiltForSize = opening?.kind === 'renewed' && opening.reason === 'overflow';

  return isRebuiltForSize && sent.length === 1 ? 'final' : 'rebuild';
}

// Forget is narrow: it erases only the records that copy what was forgotten. When one of them sits
// in the transcript the next request would send, that request renews instead, with the newest
// summary and the thread's messages as they stand. An import asks for the same with a clear.
function pickRenewalReason(records: readonly LoopRecord[]): RenewalReason | null {
  const window = collectWindow(records);

  // A fresh start opens a transcript that reads no old message, so it asks for no rebuild.
  const cleared = window.flatMap((record) =>
    record.kind === 'cleared' && record.reason !== 'fresh' ? [record.reason] : [],
  );

  const reason = cleared.at(-1);

  if (reason !== undefined) {
    return reason;
  }

  return collectLostRecords(records).length > 0 ? 'forget' : null;
}

// The records of the transcript that the next request would send without their words.
export function collectLostRecords(records: readonly LoopRecord[]): readonly LoopRecord[] {
  return collectWindow(records).filter(
    (record) =>
      record.erased &&
      (record.kind === 'input' ||
        record.kind === 'context' ||
        record.kind === 'message' ||
        record.kind === 'tool-use-ended' ||
        record.kind === 'opened' ||
        record.kind === 'renewed'),
  );
}

// What came since the newest summary or rebuild, with the rebuild itself once it lost its words.
function collectWindow(records: readonly LoopRecord[]): readonly LoopRecord[] {
  const index = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const opening = records[index];
  const windowStart = opening?.kind === 'renewed' && opening.erased ? index : index + 1;

  return records.slice(windowStart);
}

function failTurn(turnID: string, reason: FailureReason): Step {
  return { kind: 'end-turn', turnID, end: { outcome: 'failed', reason } };
}

// A retry sends the same input, so this ends the turn at once; the rest try again after a wait.
const FINAL_FAILURES: ReadonlySet<FailureKind> = new Set(['invalid_request', 'not_allowed']);

// Only the owner can fix these, so a thread that keeps retrying ends its turn at once and waits for
// the next message, as v1's conversation did; any other thread retries them, as a v1 task did.
const OWNER_FAILURES: ReadonlySet<FailureKind> = new Set([
  'billing',
  'quota',
  'account',
  'model_not_found',
]);

// A provider can name any time, so nixie holds a turn for no longer than this on its word.
const LONGEST_PROVIDER_WAIT_MS = 24 * 60 * 60_000;

function pickRequestStep(
  records: readonly LoopRecord[],
  turn: readonly LoopRecord[],
  turnID: string,
  facts: StepFacts,
): Step {
  const settings = facts.settings;
  const lastMessage = turn.findLast((record) => record.kind === 'message');
  const lastCompacted = turn.findLast((record) => record.kind === 'compacted');
  const sinceSeq = Math.max(lastMessage?.seq ?? 0, lastCompacted?.seq ?? 0);

  // The failures since the transcript last changed: an answer or a summary resets the count.
  const ends = turn.filter(
    (record) =>
      record.kind === 'request-ended' &&
      record.seq > sinceSeq &&
      !isFailedCompaction(record) &&
      !isUncountedEnd(record),
  );

  const lastEnd = ends.at(-1);

  if (
    lastEnd !== undefined &&
    lastEnd.kind === 'request-ended' &&
    lastEnd.error !== null &&
    (FINAL_FAILURES.has(lastEnd.error) || (facts.isLasting && OWNER_FAILURES.has(lastEnd.error)))
  ) {
    return failTurn(turnID, { kind: 'model', error: lastEnd.error });
  }

  const unanswered = facts.isLasting
    ? countTrailingCuts(ends)
    : countTurnFailures(turn.filter((record) => record.seq > (lastMessage?.seq ?? 0)));

  if (unanswered >= settings.unansweredLimit) {
    return failTurn(turnID, { kind: 'unanswered', count: unanswered });
  }

  const refusedUntilMs = findRefusedUntilMs(turn, facts);

  if (refusedUntilMs !== null && facts.nowMs < refusedUntilMs) {
    return { kind: 'wait', untilMs: refusedUntilMs };
  }

  const retryAtMs =
    lastEnd?.kind === 'request-ended' && lastEnd.error !== null && lastEnd.error !== 'overflow'
      ? Math.max(
          lastEnd.atMs + pickRetryDelayMs(ends, facts),
          Math.min(lastEnd.retryAtMs ?? 0, lastEnd.atMs + LONGEST_PROVIDER_WAIT_MS),
        )
      : null;

  const isEarly = retryAtMs !== null && facts.nowMs < retryAtMs;
  const cutBy = isEarly ? pickWaitCut(turn, facts) : null;

  if (isEarly && cutBy === null) {
    return { kind: 'wait', untilMs: retryAtMs };
  }

  const refusal = pickRefusalEnd(records, turn, turnID, facts);

  if (refusal !== null) {
    return refusal;
  }

  const requests = turn.filter(
    (record) => record.kind === 'request-started' && record.purpose === 'turn',
  ).length;

  const uncounted = turn.filter(
    (record) =>
      record.kind === 'request-ended' &&
      record.purpose === 'turn' &&
      (record.error === 'auth' || record.cutBy === 'forget'),
  ).length;

  if (facts.requestLimit !== null && requests - uncounted >= facts.requestLimit) {
    return { kind: 'end-turn', turnID, end: { outcome: 'limit' } };
  }

  const renewal = pickRenewalReason(records);

  if (renewal !== null) {
    return { kind: 'renew', turnID, reason: renewal };
  }

  if (pickOverflow(turn) === 'rebuild') {
    return { kind: 'renew', turnID, reason: 'overflow' };
  }

  const opening = pickOpening(records, facts);

  if (opening !== null) {
    return { ...opening, turnID };
  }

  if (facts.hasContext && collectUnmatchedInputs(turn).length > 0) {
    return { kind: 'context', turnID };
  }

  const changedBy = facts.hasContext ? findUnaskedChange(turn) : null;

  if (changedBy !== null) {
    return { kind: 'change-context', turnID, requestID: changedBy };
  }

  const tokensLeft = requests === 0 && facts.isLasting ? findHeadsUp(records, settings) : null;

  if (tokensLeft !== null && !turn.some((record) => record.kind === 'heads-up')) {
    return { kind: 'heads-up', turnID, tokensLeft };
  }

  const contextTokens = findContextTokens(records);

  if (
    requests === 0 &&
    lastCompacted === undefined &&
    !turn.some((record) => isFailedCompaction(record) && !isUncountedEnd(record)) &&
    contextTokens !== null &&
    contextTokens >= settings.compactionThreshold * settings.contextWindow
  ) {
    return { kind: 'compact', turnID, contextTokens };
  }

  return { kind: 'request', turnID, cutBy };
}

// A compaction that failed leaves the turn on the transcript it has, so it counts for nothing in the
// turn, and the next turn's start tries again. One that an interrupt or a restart cut is no failure.
export function isFailedCompaction(record: LoopRecord): boolean {
  return (
    record.kind === 'request-ended' &&
    record.purpose === 'compaction' &&
    record.outcome === 'failed'
  );
}

// A refused key and a cut that no restart made are nobody's failed try. The turn waits for the key, and
// goes on at once after a forget.
function isUncountedEnd(record: LoopRecord): boolean {
  return (
    record.kind === 'request-ended' &&
    (record.error === 'auth' || record.cutBy === 'forget' || record.cutBy === 'user')
  );
}

// The requests at the end of the row that the model never answered because nothing reached it: a
// restart cut them, or their sandbox failed. A transient failure breaks the row, as in v1.
function countTrailingCuts(ends: readonly LoopRecord[]): number {
  const lastOther = ends.findLastIndex(
    (record) =>
      record.kind === 'request-ended' && record.error !== null && !isSandboxFailure(record.error),
  );

  return ends.length - lastOther - 1;
}

// A failed request counts from the model's last answer, and so does each cut after the first, which
// is free: v1 counted a task step's errors so. A summary that failed counts for nothing.
function countTurnFailures(sinceAnswer: readonly LoopRecord[]): number {
  let errors = 0;
  let cuts = 0;

  for (const record of sinceAnswer.filter((candidate) => !isUncountedEnd(candidate))) {
    if (
      record.kind === 'request-ended' &&
      record.error !== null &&
      record.error !== 'overflow' &&
      !isFailedCompaction(record)
    ) {
      errors += 1;
    }

    if (record.kind === 'request-ended' && record.error === null) {
      cuts += 1;
    }
  }

  return errors + Math.max(cuts - 1, 0);
}

// The first refused key asks for the model again at once, because the user may have connected a new
// one since the request began. Refusals in a row then wait a little longer each time, so a thread
// whose feature marks no refusal never sends without a pause.
function findRefusedUntilMs(turn: readonly LoopRecord[], facts: StepFacts): number | null {
  const ends = turn.filter(
    (record) => record.kind === 'request-ended' || record.kind === 'message',
  );

  const lastOther = ends.findLastIndex(
    (record) => record.kind !== 'request-ended' || record.error !== 'auth',
  );

  const refusals = ends.slice(lastOther + 1);
  const last = refusals.at(-1);

  if (last === undefined || refusals.length < 2) {
    return null;
  }

  const settings = facts.settings;
  const delayMs = settings.minRecheckMs * 2 ** (refusals.length - 2);

  return last.atMs + Math.min(delayMs, settings.maxRetryDelayMs);
}

// A thread that keeps retrying backs off, doubling up to the longest wait; any other waits the same
// each time, as v1's task steps did.
function pickRetryDelayMs(ends: readonly LoopRecord[], facts: StepFacts): number {
  const settings = facts.settings;

  if (!facts.isLasting) {
    return settings.retryDelayMs;
  }

  const failures = ends.filter(
    (record) =>
      record.kind === 'request-ended' && record.error !== null && record.error !== 'overflow',
  );

  return Math.min(settings.retryDelayMs * 2 ** (failures.length - 1), settings.maxRetryDelayMs);
}

// The newest waiting message cuts the wait once: a request it already cut records it, in the log's
// order, so a restart or a second message in the same millisecond changes nothing.
function pickWaitCut(turn: readonly LoopRecord[], facts: StepFacts): string | null {
  const messageID = facts.newMessageID;

  if (!facts.isLasting || messageID === null) {
    return null;
  }

  const isUsed = turn.some(
    (record) => record.kind === 'request-started' && record.cutBy === messageID,
  );

  return isUsed ? null : messageID;
}
