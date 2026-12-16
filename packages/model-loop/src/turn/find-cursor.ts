import type { LoopRecord } from '../state/types.ts';

// The newest message the transcript has read, or null before the first.
export function findCursor(records: readonly LoopRecord[]): string | null {
  const last = records.findLast((record) => record.kind === 'input' || record.kind === 'cursor');

  return last?.kind === 'input' || last?.kind === 'cursor' ? last.messageID : null;
}
