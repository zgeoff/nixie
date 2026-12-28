import type { LoopRecord } from '../state/types.ts';
import { isFailedCompaction } from './is-failed-compaction.ts';

// rebuild: the model refused the newest request for its size. final: that request was also the
// first one, cuts aside, on a transcript that a refusal for size rebuilt. The turn's requests
// before its newest rebuild or summary went out on another transcript.
export function pickOverflow(turn: readonly LoopRecord[]): 'rebuild' | 'final' | null {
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
