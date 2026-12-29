import type { LoopRecord } from '../state/types.ts';
import { isFailedCompaction } from '../turn/is-failed-compaction.ts';
import { isUncountedEnd } from '../turn/is-uncounted-end.ts';
import { collectCalls } from './collect-calls.ts';
import type { TurnView } from './types.ts';

// Each turn that the records hold from its first input on, oldest first. failedBefore: how many
// summaries had failed in a row before the first record.
export function collectTurns(
  records: readonly LoopRecord[],
  failedBefore: number,
): readonly TurnView[] {
  const turnIDs = [
    ...new Set(records.flatMap((record) => (record.kind === 'input' ? [record.turnID] : []))),
  ];

  const calls = collectCalls(records);
  const failures = collectFailedSummaries(records, failedBefore);

  return turnIDs.flatMap((turnID) => {
    const ofTurn = records.filter((record) => 'turnID' in record && record.turnID === turnID);
    const started = ofTurn.find((record) => record.kind === 'input');
    const lastSeq = ofTurn.at(-1)?.seq ?? 0;
    const lastRequest = ofTurn.findLast((record) => record.kind === 'request-started');

    if (started === undefined) {
      return [];
    }

    return [
      {
        turnID,
        startedAtMs: started.atMs,
        ...pickEnd(ofTurn),
        ...(lastRequest === undefined ? {} : { lastRequestID: lastRequest.requestID }),
        tools: calls
          .filter((call) => call.input.turnID === turnID)
          .map((call) => ({
            name: call.name,
            outcome: call.ended?.outcome ?? null,
            actionID: call.ended?.actionID ?? null,
          })),
        context: pickContext(ofTurn),
        failedSummaries: failures.findLast((failure) => failure.seq <= lastSeq)?.count ?? 0,
        compaction: pickCompaction(ofTurn),
        shownItems: collectShownItems(ofTurn),
      },
    ];
  });
}

interface FailedSummaries {
  readonly seq: number;
  readonly count: number;
}

// The count as each record leaves it. A summary that is kept starts it again, and so does another
// transcript.
function collectFailedSummaries(
  records: readonly LoopRecord[],
  before: number,
): readonly FailedSummaries[] {
  const counts: FailedSummaries[] = [{ seq: 0, count: before }];

  for (const record of records) {
    if (isFailedCompaction(record) && !isUncountedEnd(record)) {
      counts.push({ seq: record.seq, count: (counts.at(-1)?.count ?? 0) + 1 });
    }

    if (record.kind === 'compacted' || record.kind === 'renewed' || record.kind === 'cleared') {
      counts.push({ seq: record.seq, count: 0 });
    }
  }

  return counts;
}

function pickEnd(
  records: readonly LoopRecord[],
): Pick<TurnView, 'endedAtMs' | 'outcome' | 'replyID'> {
  const ended = records.findLast((record) => record.kind === 'turn-ended');

  if (ended?.kind !== 'turn-ended') {
    return { endedAtMs: null, outcome: null, replyID: null };
  }

  const answer = records.findLast((record) => record.kind === 'message');
  const reply = answer?.kind === 'message' && answer.stop !== 'tool_uses' ? answer.reply : null;

  return { endedAtMs: ended.atMs, outcome: ended.outcome, replyID: reply?.id ?? null };
}

function pickContext(records: readonly LoopRecord[]): TurnView['context'] {
  const index = records.findLastIndex(
    (record) => record.kind === 'message' && record.contextTokens !== null,
  );

  const answer = records[index];

  const request = records
    .slice(0, Math.max(index, 0))
    .findLast((record) => record.kind === 'request-started');

  const tokens = answer?.kind === 'message' ? answer.contextTokens : null;
  const window = request?.kind === 'request-started' ? request.contextWindow : undefined;

  return tokens === null || window === undefined ? null : { tokens, window };
}

// What the next answer read is what the summary left, since nothing measures a transcript before its
// provider reads it.
function pickCompaction(records: readonly LoopRecord[]): TurnView['compaction'] {
  const index = records.findIndex((record) => record.kind === 'compacted');
  const compacted = records[index];

  if (compacted?.kind !== 'compacted' || compacted.cause === undefined) {
    return null;
  }

  const answer = records.slice(index + 1).find((record) => record.kind === 'message');

  return {
    cause: compacted.cause,
    tokensBefore: compacted.tokensBefore ?? null,
    tokensAfter: answer?.kind === 'message' ? answer.contextTokens : null,
  };
}

function collectShownItems(records: readonly LoopRecord[]): readonly string[] {
  const shownItems = records.flatMap((record) => {
    if (record.kind === 'context' || record.kind === 'tool-use-ended') {
      return record.shownItems;
    }

    return record.kind === 'input' && !record.wake ? (record.shownItems ?? []) : [];
  });

  return [...new Set(shownItems)];
}
