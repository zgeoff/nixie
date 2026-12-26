import type { ActionRecord } from '../activity/types.ts';

// Whether nothing more can come of the action: its send ended for good, or it ended and sent nothing.
// A send with an unknown end can still be settled.
export function isEndedRecord(record: ActionRecord | undefined): boolean {
  const outcome = record?.sends[0]?.outcome;

  if (record === undefined || outcome === 'pending' || outcome === 'unknown') {
    return false;
  }

  return (
    outcome !== undefined ||
    (record.result !== 'asked' && record.result !== 'preparing' && record.result !== 'sending')
  );
}
