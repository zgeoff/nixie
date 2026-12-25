import type { WaitRow } from './types.ts';

// Whether a wait that an operation set for its asker, such as one for the reply to a mail, has woken the
// thread since it was set.
export function hasAnswered(row: Pick<WaitRow, 'owner' | 'last_wake_at_ms' | 'since_ms'>): boolean {
  // A wait set again for something else keeps its last wake, which is from before its new start.
  return (
    row.owner === 'asker' && row.last_wake_at_ms !== null && row.last_wake_at_ms >= row.since_ms
  );
}
