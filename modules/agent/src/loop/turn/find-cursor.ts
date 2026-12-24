import type { LoopRecord } from '../state/types.ts';

// The newest message the transcript has read, or null before the first. A wake turn reads no
// message, so it leaves the cursor where the last message read put it, and so does a message read again.
export function findCursor(records: readonly LoopRecord[]): string | null {
  const last = records.findLast(
    (record) =>
      (record.kind === 'input' && !record.wake && record.isReadAgain !== true) ||
      record.kind === 'cursor',
  );

  return (last?.kind === 'input' && !last.wake) || last?.kind === 'cursor' ? last.messageID : null;
}
