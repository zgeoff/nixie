import type { LoopRecord } from './types.ts';

// The key of each sandbox that the thread's requests may have run in: the thread's own, and one for
// each transcript that opened since.
export function collectGuestKeys(
  records: readonly LoopRecord[],
  threadID: string,
): readonly string[] {
  const opened = records.filter(
    (record) =>
      record.kind === 'cleared' || record.kind === 'compacted' || record.kind === 'renewed',
  );

  return [threadID, ...opened.map((record) => record.eventID)];
}
