import type { ActionRecord } from './types.ts';

// The open actions that run now and that the list doesn't hold yet. One that waits on you is in the
// list from when it asked, and so is one that you approved, once you load that far back.
export function collectRunningRecords(
  open: readonly ActionRecord[],
  listed: readonly ActionRecord[],
): readonly ActionRecord[] {
  const listedIDs = new Set(listed.map((record) => record.id));

  return open.filter((record) => record.result === 'preparing' && !listedIDs.has(record.id));
}
