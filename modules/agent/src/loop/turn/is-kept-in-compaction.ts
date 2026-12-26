import type { LoopRecord } from '../state/types.ts';

// What stays word for word of the turn that compacted: its messages, their news and context, and the
// heads-up. Its answers and results are in the summary.
export function isKeptInCompaction(record: LoopRecord): boolean {
  return (
    record.kind === 'input' ||
    record.kind === 'news' ||
    record.kind === 'context' ||
    record.kind === 'heads-up'
  );
}
