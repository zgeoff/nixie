import type { LoopRecord } from '../state/types.ts';
import { isFailedCompaction } from './is-failed-compaction.ts';
import { isUncountedEnd } from './is-uncounted-end.ts';

// A credential wait resumes the same attempt. Rebuilding or shortening the transcript starts a new count.
export function collectSummaryFailures(records: readonly LoopRecord[]): readonly LoopRecord[] {
  const start = records.findLastIndex(
    (record) =>
      record.kind === 'compacted' || record.kind === 'renewed' || record.kind === 'cleared',
  );

  return records
    .slice(start + 1)
    .filter((record) => isFailedCompaction(record) && !isUncountedEnd(record));
}
