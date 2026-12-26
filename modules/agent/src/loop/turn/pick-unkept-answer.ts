import type { LoopRecord } from '../state/types.ts';
import type { AnsweredRequest } from './types.ts';

// The answer to the turn's newest request that a hook refused, while the same request would go out
// again, or null once something came since that the model has yet to read.
export function pickUnkeptAnswer(
  unkept: AnsweredRequest | null,
  records: readonly LoopRecord[],
): AnsweredRequest | null {
  const startedAt = records.findLastIndex((record) => record.kind === 'request-started');
  const started = records[startedAt];

  if (started?.kind !== 'request-started' || started.requestID !== unkept?.requestID) {
    return null;
  }

  const isSame = records
    .slice(startedAt + 1)
    .every((record) => record.kind === 'request-ended' || record.kind === 'cleared');

  return isSame ? unkept : null;
}
