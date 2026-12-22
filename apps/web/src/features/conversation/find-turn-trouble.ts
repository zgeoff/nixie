import type { TranscriptRecord, TurnTrouble } from './types.ts';

// What the conversation's newest records say went wrong. A failed turn counts until another begins,
// and failed summaries until one works or the transcript is rebuilt.
export function findTurnTrouble(records: readonly TranscriptRecord[]): TurnTrouble {
  const lastTurn = records.findLast(
    (record) => record.kind === 'input' || record.kind === 'turn-ended',
  );

  const lastRebuilt = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  return {
    hasFailedTurn: lastTurn?.kind === 'turn-ended' && lastTurn.detail['outcome'] === 'failed',
    failedSummaries: records
      .slice(lastRebuilt + 1)
      .filter(
        (record) =>
          record.kind === 'request-ended' &&
          record.detail['purpose'] === 'compaction' &&
          record.detail['outcome'] === 'failed',
      ).length,
  };
}
