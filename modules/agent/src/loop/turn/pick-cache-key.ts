import type { LoopRecord } from '../state/types.ts';
import { findFreshStart } from './find-fresh-start.ts';

// Names the thread's current transcript, whose requests share one cache and one sandbox: its newest
// summary or rebuild, then its fresh start, then the thread itself.
export function pickCacheKey(records: readonly LoopRecord[], threadID: string): string {
  const start = records.findLast(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  return (start ?? findFreshStart(records))?.eventID ?? threadID;
}
