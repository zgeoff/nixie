import type { LoopRecord } from '../state/types.ts';
import { dropOmittedTurns } from './drop-omitted-turns.ts';

// The shown items that the thread's newest answer followed, since the last fresh start. Those after it
// are left out, because the model may never have read them, as when every request since then failed.
export function collectHeardItems(allRecords: readonly LoopRecord[]): string[] {
  const records = dropOmittedTurns(allRecords);
  const answered = records.findLastIndex((record) => record.kind === 'message');

  return records
    .slice(0, answered + 1)
    .flatMap((record) => (record.kind === 'context' && !record.erased ? record.shownItems : []));
}
