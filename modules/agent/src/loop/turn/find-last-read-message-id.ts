import type { LoopRecord } from '../state/types.ts';

// The newest message the transcript has read, or null before the first. A wake turn reads no message.
export function findLastReadMessageID(records: readonly LoopRecord[]): string | null {
  const last = records.findLast((record) => record.kind === 'input' && !record.wake);

  return last?.kind === 'input' && !last.wake ? last.messageID : null;
}
