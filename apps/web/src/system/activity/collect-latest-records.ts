import type { ActionRecord } from './types.ts';

// One row per action, from records newest first: an action shows again in the log when its result
// changes, such as asked, then done, so its first record holds its newest result.
export function collectLatestRecords(records: readonly ActionRecord[]): readonly ActionRecord[] {
  const byID = new Map<string, ActionRecord>();

  for (const record of records) {
    if (!byID.has(record.id)) {
      byID.set(record.id, record);
    }
  }

  return [...byID.values()];
}
