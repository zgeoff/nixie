import type { LoopRecord } from '../state/types.ts';

// A compaction that failed leaves the turn on the transcript it has, so it counts for nothing in the
// turn, and the next turn's start tries again. One that an interrupt or a restart cut is no failure.
export function isFailedCompaction(record: LoopRecord): boolean {
  return (
    record.kind === 'request-ended' &&
    record.purpose === 'compaction' &&
    record.outcome === 'failed'
  );
}
