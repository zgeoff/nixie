import type { ForgetResult } from '@heynixie/kernel';
import type { RemoveOptions } from '@heynixie/secrets';
import { ENTRY_SUBJECT_TYPE } from '../constants.ts';
import type { Entry, VaultPlan, VaultWriteTx } from '../types.ts';

// Erases the entry's words and its pages, and removes what it holds with the key of its lock.
export async function writeEntryEnd(
  tx: VaultWriteTx,
  plan: Pick<VaultPlan, 'secrets' | 'timers'>,
  entry: Entry,
  options?: RemoveOptions,
): Promise<ForgetResult> {
  for (const ref of [...entry.refs, ...(entry.nextRef === null ? [] : [entry.nextRef])]) {
    await plan.secrets.remove(tx, ref, options);
  }

  if (entry.isPending) {
    await plan.timers.cancel(tx.wired, entry.entryID);
  }

  return tx.forget({ type: ENTRY_SUBJECT_TYPE, id: entry.entryID });
}
