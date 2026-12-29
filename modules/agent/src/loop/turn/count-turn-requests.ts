import type { LoopRecord } from '../state/types.ts';

// A summary that calls tools spends a request on each round. Its final text is not a round.
export function countTurnRequests(turn: readonly LoopRecord[]): number {
  const summaries = new Set<string>();

  let count = 0;

  for (const record of turn) {
    if (record.kind === 'request-started') {
      if (record.purpose === 'compaction') {
        summaries.add(record.requestID);
      } else {
        count += 1;
      }
    }

    if (record.kind === 'message' && summaries.has(record.requestID)) {
      count += 1;
    }

    if (
      record.kind === 'request-ended' &&
      record.purpose === 'turn' &&
      (record.error === 'auth' || record.cutBy === 'forget')
    ) {
      count -= 1;
    }
  }

  return count;
}
