import type { FailureKind, PictureLimit, SentTo } from '../../types.ts';
import type {
  LoopRecord,
  OpeningReason,
  RenewalReason,
  RequestPurpose,
  ToolUseRef,
} from '../state/types.ts';
import type { LoopSettings } from '../types.ts';
import { collectEndsInUse } from './collect-ends-in-use.ts';
import { collectMovedTurn } from './collect-moved-turn.ts';
import { collectSummaryFailures } from './collect-summary-failures.ts';
import { collectUnmatchedInputs } from './collect-unmatched-inputs.ts';
import { findContextTokens } from './find-context-tokens.ts';
import { findHeadsUp } from './find-heads-up.ts';
import type { Oversize } from './find-oversize.ts';
import { findRefusedUntilMs } from './find-refused-until-ms.ts';
import { findUnaskedChange } from './find-unasked-change.ts';
import { hasTooManyPictures } from './has-too-many-pictures.ts';
import { isFailedCompaction } from './is-failed-compaction.ts';
import { isSandboxFailure } from './is-sandbox-failure.ts';
import { isUncountedEnd } from './is-uncounted-end.ts';
import { pickOpenRequest } from './pick-open-request.ts';
import { pickOpening } from './pick-opening.ts';
import type { OpeningFacts } from './pick-opening.ts';
import { pickOverflow } from './pick-overflow.ts';

export type FailureReason =
  | { readonly kind: 'model'; readonly error: FailureKind }
  | { readonly kind: 'output-cap' }
  | { readonly kind: 'unanswered'; readonly count: number }

  // One message holds more pictures than a request carries, so nothing was sent.
  | { readonly kind: 'too-many-pictures'; readonly limit: PictureLimit }

  // The request takes more bytes than its provider carries, so nothing was sent.
  | ({ readonly kind: 'request-too-large' } & Oversize)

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

  // reason: the failure that asks for the wait. auth is a refused key.
  | { readonly kind: 'wait'; readonly untilMs: number; readonly reason: FailureKind }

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
    | 'compactionFailureLimit'
    | 'headsUp'
    | 'unansweredLimit'
    | 'retryDelayMs'
    | 'maxRetryDelayMs'
    | 'minRecheckMs'
  >;

  // The pictures that one request carries, or null while no model is known, or for one that sees none.
  readonly pictureLimit: PictureLimit | null;

  // Whether any context reader is wired, so the turn reads context for its messages before a request.
  readonly hasContext: boolean;

  // The thread is there for good, as a conversation is. It is warned before compaction, and it
  // retries a passing failure with no limit. A thread that works for a run is told of no
  // compaction, and each of its failed requests counts toward the limit.
  readonly isLasting: boolean;

  // The newest message that waits behind the open turn, or null. On a lasting thread it cuts one
  // retry's wait short, and never a second.
  readonly newMessageID: string | null;

  // How many requests a turn may send, or null for no limit.
  readonly requestLimit: number | null;

  // The run the thread works for now, or null; a turn opened under another one stops, so a run's work
  // never joins a turn that isn't its own.
  readonly scopeID: string | null;

  // The log's place of the last connect of the model's provider, or null when there is none.
  readonly connectedSeq: number | null;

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
  const open = pickOpenRequest(turnRecords);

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

// The end of a turn whose rebuilt transcript was refused for its size too, or null. When the transcript
// has lost words since, the oversized record may be among them, so another rebuild goes first and the
// request again.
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

// Imported history may already carry a request to rebuild. Lost words give 'forget' here, whatever took
// them, because only the log knows which of them expired. The rebuild asks it and records the cause.
function pickRenewalReason(records: readonly LoopRecord[]): RenewalReason | null {
  const window = collectWindow(records);

  // A fresh start reads no old message. A missing model clears only the choice, since the same
  // model may return. The opening checks the replacement once it is known.
  const cleared = window.flatMap((record) =>
    record.kind === 'cleared' && record.reason !== 'fresh' && record.reason !== 'model'
      ? [record.reason]
      : [],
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

// What came since the newest summary or rebuild, with the rebuild itself once it lost its words, and with
// the turn that it moved to another model.
function collectWindow(records: readonly LoopRecord[]): readonly LoopRecord[] {
  const index = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const opening = records[index];
  const windowStart = opening?.kind === 'renewed' && opening.erased ? index : index + 1;

  const moved =
    opening?.kind === 'renewed' && opening.reason === 'model'
      ? collectMovedTurn(collectOpenTurn(records.slice(0, index)))
      : [];

  return [...moved, ...records.slice(windowStart)];
}

function failTurn(turnID: string, reason: FailureReason): Step {
  return { kind: 'end-turn', turnID, end: { outcome: 'failed', reason } };
}

// A retry sends the same input, so this ends the turn at once; the rest try again after a wait.
const FINAL_FAILURES: ReadonlySet<FailureKind> = new Set(['invalid_request', 'not_allowed']);

// Only the owner can fix these, so a thread that keeps retrying ends its turn at once and waits for
// the next message. Any other thread retries them.
const OWNER_FAILURES: ReadonlySet<FailureKind> = new Set([
  'billing',
  'quota',
  'account',
  'model_not_found',
]);

function pickRequestStep(
  records: readonly LoopRecord[],
  turn: readonly LoopRecord[],
  turnID: string,
  facts: StepFacts,
): Step {
  const settings = facts.settings;
  const limit = facts.pictureLimit;

  // Only this turn's messages count, so the turn after it goes on with the message's words alone.
  if (limit !== null && hasTooManyPictures(turn, limit)) {
    return failTurn(turnID, { kind: 'too-many-pictures', limit });
  }

  const lastMessage = turn.findLast((record) => record.kind === 'message');

  const capped = turn.filter(
    (record) =>
      record.seq > (lastMessage?.seq ?? 0) &&
      record.kind === 'request-ended' &&
      record.purpose === 'turn' &&
      record.stop === 'output_cap',
  );

  if (capped.length > 1) {
    return failTurn(turnID, { kind: 'output-cap' });
  }

  const lastCompacted = turn.findLast((record) => record.kind === 'compacted');
  const capSeq = capped[0]?.seq ?? 0;
  const sinceSeq = Math.max(lastMessage?.seq ?? 0, lastCompacted?.seq ?? 0, capSeq);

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
    : countTurnFailures(
        turn.filter((record) => record.seq > Math.max(lastMessage?.seq ?? 0, capSeq)),
      );

  if (unanswered >= settings.unansweredLimit) {
    return failTurn(turnID, { kind: 'unanswered', count: unanswered });
  }

  const refusedUntilMs = findRefusedUntilMs(turn, facts);
  const retry = pickRetryWait(collectEndsInUse(turn, ends, facts), facts);
  const isEarly = retry !== null && facts.nowMs < retry.untilMs;
  const cutBy = isEarly ? pickWaitCut(turn, facts) : null;
  const isHeld = isEarly && cutBy === null;

  // When both waits stand, the later one says when the next request can go out.
  if (
    refusedUntilMs !== null &&
    facts.nowMs < refusedUntilMs &&
    !(isHeld && retry.untilMs > refusedUntilMs)
  ) {
    return { kind: 'wait', untilMs: refusedUntilMs, reason: 'auth' };
  }

  if (isHeld) {
    return retry;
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

  if (capSeq > 0 && !turn.some((record) => record.kind === 'renewed' && record.seq > capSeq)) {
    return { kind: 'renew', turnID, reason: 'output-cap' };
  }

  if (requests === 0 && collectSummaryFailures(records).length >= settings.compactionFailureLimit) {
    return { kind: 'renew', turnID, reason: 'compaction-failed' };
  }

  if (pickOverflow(turn) === 'rebuild') {
    return { kind: 'renew', turnID, reason: 'overflow' };
  }

  const opening = pickOpening(records, facts);

  if (opening !== null) {
    // The words for a changed prompt say that calls are gone, and those for another model don't.
    return opening.reason === 'model' && opening.kind === 'renew' && hasLostCalls(turn)
      ? { kind: 'renew', turnID, reason: 'definitions' }
      : { ...opening, turnID };
  }

  if (facts.hasContext && collectUnmatchedInputs(turn).length > 0) {
    return { kind: 'context', turnID };
  }

  const changedBy = facts.hasContext ? findUnaskedChange(turn) : null;

  if (changedBy !== null) {
    return { kind: 'change-context', turnID, requestID: changedBy };
  }

  const isSummarizing = requests === 0 && lastMessage !== undefined && lastCompacted === undefined;

  const tokensLeft =
    requests === 0 && !isSummarizing && facts.isLasting ? findHeadsUp(records, settings) : null;

  if (tokensLeft !== null && !turn.some((record) => record.kind === 'heads-up')) {
    return { kind: 'heads-up', turnID, tokensLeft };
  }

  const contextTokens = findContextTokens(records);

  if (
    requests === 0 &&
    lastCompacted === undefined &&
    !turn.some((record) => isFailedCompaction(record) && !isUncountedEnd(record)) &&
    (isSummarizing ||
      (contextTokens !== null &&
        contextTokens >= settings.compactionThreshold * settings.contextWindow))
  ) {
    return { kind: 'compact', turnID, contextTokens };
  }

  return { kind: 'request', turnID, cutBy };
}

// The requests at the end of the row that the model never answered because nothing reached it: a
// restart cut them, or their sandbox failed. A transient failure breaks the row.
function countTrailingCuts(ends: readonly LoopRecord[]): number {
  const lastOther = ends.findLastIndex(
    (record) =>
      record.kind === 'request-ended' && record.error !== null && !isSandboxFailure(record.error),
  );

  return ends.length - lastOther - 1;
}

// A failed request counts from the model's last answer, and so does each cut after the first, which
// is free. A summary that failed counts for nothing.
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

// A provider can name any time, so nixie holds a turn for no longer than this on its word.
const LONGEST_PROVIDER_WAIT_MS = 24 * 60 * 60_000;

// The wait may be over by now, because a message may cut only one that still stands.
function pickRetryWait(
  ends: readonly LoopRecord[],
  facts: StepFacts,
): Extract<Step, { readonly kind: 'wait' }> | null {
  const last = ends.at(-1);

  if (last?.kind !== 'request-ended' || last.error === null || last.error === 'overflow') {
    return null;
  }

  const untilMs = Math.max(
    last.atMs + pickRetryDelayMs(ends, facts),
    Math.min(last.retryAtMs ?? 0, last.atMs + LONGEST_PROVIDER_WAIT_MS),
  );

  return { kind: 'wait', untilMs, reason: last.error };
}

// A thread that keeps retrying backs off, doubling up to the longest wait; any other waits the same
// each time.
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

// Whether an earlier rebuild of the turn took out calls, which no later transcript can give back.
function hasLostCalls(turn: readonly LoopRecord[]): boolean {
  const cutIndex = turn.findLastIndex(
    (record) => record.kind === 'renewed' && record.reason !== 'model',
  );

  return turn.slice(0, Math.max(cutIndex, 0)).some((record) => record.kind === 'message');
}
