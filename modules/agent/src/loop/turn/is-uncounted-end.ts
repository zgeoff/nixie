import type { LoopRecord } from '../state/types.ts';

// A refused key and a cut that no restart made are nobody's failed try. The turn waits for the key, and
// goes on at once after a forget.
export function isUncountedEnd(record: LoopRecord): boolean {
  return (
    record.kind === 'request-ended' &&
    (record.error === 'auth' || record.cutBy === 'forget' || record.cutBy === 'user')
  );
}
