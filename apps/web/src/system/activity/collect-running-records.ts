import type { ActionRecord } from './types.ts';

// The open actions that run now and that the list doesn't hold yet. One that you approved is in the
// list already, from when it asked, and one that waits on you is there too.
export function collectRunningRecords(
  open: readonly ActionRecord[],
  listed: readonly ActionRecord[],
): readonly ActionRecord[] {
  const listedIDs = new Set(listed.map((record) => record.id));

  return open.filter((record) => record.result === 'preparing' && !listedIDs.has(record.id));
}
