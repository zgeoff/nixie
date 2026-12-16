import type { CallRef, LoopRecord, RequestPurpose } from '../state/types.ts';
import type { FailureKind, LoopSettings } from '../types.ts';

export type FailureReason =
  | { readonly kind: 'model'; readonly error: FailureKind }
  | { readonly kind: 'unanswered'; readonly count: number }
  | { readonly kind: 'overflow-after-compaction' };

// silent: a call ended the turn with nothing sent.
export type TurnEnd =
  | { readonly outcome: 'finished'; readonly silent?: true }
  | { readonly outcome: 'interrupted' }
  | { readonly outcome: 'limit' }
  | { readonly outcome: 'failed'; readonly reason: FailureReason };

// What one pass does next on a thread, read from its records alone.
export type Step =
  | { readonly kind: 'idle' }
  | {
      readonly kind: 'close-request';
      readonly turnID: string;
      readonly requestID: string;
      readonly purpose: RequestPurpose;
    }
  | { readonly kind: 'wait' }
  | { readonly kind: 'end-call'; readonly turnID: string; readonly call: CallRef }
  | { readonly kind: 'skip-call'; readonly turnID: string; readonly call: CallRef }
  | { readonly kind: 'call'; readonly turnID: string; readonly call: CallRef }
  | { readonly kind: 'context'; readonly turnID: string }
  | { readonly kind: 'compact'; readonly turnID: string; readonly contextTokens: number | null }
  | { readonly kind: 'renew'; readonly turnID: string }
  | { readonly kind: 'request'; readonly turnID: string }
  | { readonly kind: 'end-turn'; readonly turnID: string; readonly end: TurnEnd };

export interface StepFacts {
  readonly settings: Pick<
    LoopSettings,
    | 'contextWindow'
    | 'compactionThreshold'
    | 'maxRequestsPerTurn'
    | 'unansweredLimit'
    | 'retryDelayMs'
  >;

  // Whether any context reader is wired, so a turn reads its context once before its request.
  readonly hasContext: boolean;
  readonly nowMs: number;
}

// Takes every record of one thread in seq order. A pass recovers what a killed pass left before it
// sends anything new: an open request ends as interrupted, and a call with an intent and no result
// ends as unknown and is never sent again.
export function pickStep(records: readonly LoopRecord[], facts: StepFacts): Step {
  const turn = collectOpenTurn(records);

  if (turn === null) {
    return { kind: 'idle' };
  }

  const turnID = turn.turnID;
  const turnRecords = turn.records;
  const open = findOpenRequest(turnRecords);

  if (open !== null) {
    return { kind: 'close-request', turnID, requestID: open.requestID, purpose: open.purpose };
  }

  const round = pickRoundStep(turnRecords, turnID);

  // An interrupt closes every call the round left unanswered first: a provider refuses a
  // transcript with a call that has no result, and that would fail every later turn.
  if (turnRecords.some((record) => record.kind === 'interrupt' && record.turnID === turnID)) {
    return round?.kind === 'call'
      ? { kind: 'skip-call', turnID, call: round.call }
      : (round ?? { kind: 'end-turn', turnID, end: { outcome: 'interrupted' } });
  }

  if (round !== null) {
    return round;
  }

  return pickRequestStep(records, turnRecords, turnID, facts);
}

interface OpenTurn {
  readonly turnID: string;
  readonly records: readonly LoopRecord[];
}

// A turn is open from its first input, or the settlement of a held call, until its turn-ended.
export function collectOpenTurn(records: readonly LoopRecord[]): OpenTurn | null {
  const lastEnd = records.findLast((record) => record.kind === 'turn-ended');
  const after = records.filter((record) => lastEnd === undefined || record.seq > lastEnd.seq);
  const first = after.find((record) => record.kind === 'input' || record.kind === 'settled');

  if (first === undefined || (first.kind !== 'input' && first.kind !== 'settled')) {
    return null;
  }

  return { turnID: first.turnID, records: after };
}

function findOpenRequest(
  records: readonly LoopRecord[],
): { readonly requestID: string; readonly purpose: RequestPurpose } | null {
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

  return isClosed ? null : { requestID: started.requestID, purpose: started.purpose };
}

// The newest answer's calls, each answered before the next request goes.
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

  if (message.stop !== 'calls') {
    return { kind: 'end-turn', turnID, end: { outcome: 'finished' } };
  }

  for (const call of message.calls) {
    const ended = later.findLast(
      (record) => record.kind === 'call-ended' && record.callID === call.id,
    );

    if (ended !== undefined && ended.kind === 'call-ended' && ended.outcome !== 'stopped') {
      continue;
    }

    const isStarted = later.some(
      (record) =>
        record.kind === 'call-started' &&
        record.callID === call.id &&
        (ended === undefined || record.seq > ended.seq),
    );

    return { kind: isStarted ? 'end-call' : 'call', turnID, call };
  }

  const endsTurn = later.some((record) => record.kind === 'call-ended' && record.endsTurn);

  return endsTurn ? { kind: 'end-turn', turnID, end: { outcome: 'finished', silent: true } } : null;
}

// A retry sends the same input, so these end the turn at once; the rest try again after a wait.
const FINAL_FAILURES: ReadonlySet<FailureKind> = new Set([
  'invalid_request',
  'auth',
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
  const lastMessage = turn.findLast((record) => record.kind === 'message');
  const lastCompacted = turn.findLast((record) => record.kind === 'compacted');
  const sinceSeq = Math.max(lastMessage?.seq ?? 0, lastCompacted?.seq ?? 0);

  // The failures since the transcript last changed: an answer or a summary resets the count.
  const ends = turn.filter((record) => record.kind === 'request-ended' && record.seq > sinceSeq);
  const lastEnd = ends.at(-1);

  if (
    lastEnd !== undefined &&
    lastEnd.kind === 'request-ended' &&
    lastEnd.error !== null &&
    FINAL_FAILURES.has(lastEnd.error)
  ) {
    return failTurn(turnID, { kind: 'model', error: lastEnd.error });
  }

  if (ends.length >= settings.unansweredLimit) {
    return failTurn(turnID, { kind: 'unanswered', count: ends.length });
  }

  if (
    lastEnd !== undefined &&
    lastEnd.kind === 'request-ended' &&
    lastEnd.error !== null &&
    lastEnd.error !== 'overflow' &&
    facts.nowMs < lastEnd.atMs + settings.retryDelayMs * 2 ** (ends.length - 1)
  ) {
    return { kind: 'wait' };
  }

  // A summary with no answer after it that still overflows can't be shortened further.
  if (ends.some((record) => record.kind === 'request-ended' && record.error === 'overflow')) {
    return lastCompacted !== undefined && lastCompacted.seq > (lastMessage?.seq ?? 0)
      ? failTurn(turnID, { kind: 'overflow-after-compaction' })
      : { kind: 'compact', turnID, contextTokens: findContextTokens(records) };
  }

  const requests = turn.filter(
    (record) => record.kind === 'request-started' && record.purpose === 'turn',
  ).length;

  if (requests >= settings.maxRequestsPerTurn) {
    return { kind: 'end-turn', turnID, end: { outcome: 'limit' } };
  }

  if (isRenewalDue(records)) {
    return { kind: 'renew', turnID };
  }

  // A turn that only woke reads no context, so the model gets nothing it didn't ask for.
  if (facts.hasContext && !isWakeTurn(turn) && !turn.some((record) => record.kind === 'context')) {
    return { kind: 'context', turnID };
  }

  const contextTokens = findContextTokens(records);

  if (
    requests === 0 &&
    lastCompacted === undefined &&
    contextTokens !== null &&
    contextTokens >= settings.compactionThreshold * settings.contextWindow
  ) {
    return { kind: 'compact', turnID, contextTokens };
  }

  return { kind: 'request', turnID };
}

function failTurn(turnID: string, reason: FailureReason): Step {
  return { kind: 'end-turn', turnID, end: { outcome: 'failed', reason } };
}

// The context of the transcript's newest answer that reported usage, or null when the transcript
// since it last opened, with a summary or a renewal, holds none.
function findContextTokens(records: readonly LoopRecord[]): number | null {
  const opening = records.findLast(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  for (const record of records.toReversed()) {
    if (opening !== undefined && record.seq < opening.seq) {
      return null;
    }

    if (record.kind === 'message' && record.contextTokens !== null) {
      return record.contextTokens;
    }
  }

  return null;
}

// A clear erased the transcript, and no renewal has opened a new one since.
function isRenewalDue(records: readonly LoopRecord[]): boolean {
  const cleared = records.findLast((record) => record.kind === 'cleared');
  const renewed = records.findLast((record) => record.kind === 'renewed');

  return cleared !== undefined && (renewed === undefined || renewed.seq < cleared.seq);
}

function isWakeTurn(turn: readonly LoopRecord[]): boolean {
  return turn.every((record) => record.kind !== 'input' || record.wake);
}
