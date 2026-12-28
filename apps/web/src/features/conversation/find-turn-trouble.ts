import type { TranscriptRecord, TurnTrouble } from './types.ts';

// What the conversation's records since its newest fresh start say went wrong. A failed turn counts
// until another begins, and failed summaries until one works or the transcript is rebuilt.
export function findTurnTrouble(all: readonly TranscriptRecord[]): TurnTrouble {
  const freshStart = all.findLastIndex(
    (record) => record.kind === 'cleared' && record.detail['reason'] === 'fresh',
  );

  const records = all.slice(freshStart + 1);

  const lastTurn = records.findLast(
    (record) => record.kind === 'input' || record.kind === 'turn-ended',
  );

  const lastRebuilt = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  return {
    failedTurnEventID:
      lastTurn?.kind === 'turn-ended' && lastTurn.detail['outcome'] === 'failed'
        ? lastTurn.eventID
        : null,
    failedSummaries: records
      .slice(lastRebuilt + 1)
      .filter(
        (record) =>
          record.kind === 'request-ended' &&
          record.detail['purpose'] === 'compaction' &&
          record.detail['outcome'] === 'failed' &&
          record.detail['error'] !== 'auth',
      ).length,
  };
}
