import type { LoopRecord } from '../state/types.ts';

// Earlier transcripts can include requests cut short when the user forgot a source.
export function isUncountedEnd(record: LoopRecord): boolean {
  return (
    record.kind === 'request-ended' &&
    (record.error === 'auth' || record.cutBy === 'forget' || record.cutBy === 'user')
  );
}
