import type { LoopRecord } from '../state/types.ts';
import type { RequestOutcome } from './types.ts';

// How a request ended, by the record that names it. A request with none is still out, was cut by a
// stop of nixie, or has an answer that nixie didn't keep.
export function pickRequestOutcome(
  records: readonly LoopRecord[],
  requestID: string,
): RequestOutcome {
  const isAnswered = records.some(
    (record) =>
      (record.kind === 'message' || record.kind === 'compacted') && record.requestID === requestID,
  );

  if (isAnswered) {
    return 'answered';
  }

  const ended = records.find(
    (record) => record.kind === 'request-ended' && record.requestID === requestID,
  );

  return ended?.kind === 'request-ended' ? ended.outcome : 'unfinished';
}
