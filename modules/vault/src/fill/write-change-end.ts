import { writeEntryChange } from '../entry/write-entry-change.ts';
import type { Entry, VaultPlan, VaultWriteTx } from '../types.ts';

// Ends a change of a password with one of the two that the entry holds: the new one when the site took
// it, which also shows that the account is ready, and the old one otherwise.
export async function writeChangeEnd(
  tx: VaultWriteTx,
  plan: Pick<VaultPlan, 'secrets' | 'timers'>,
  entry: Entry,
  isTaken: boolean,
): Promise<void> {
  if (entry.nextRef === null) {
    return;
  }

  const taken = { refs: [entry.nextRef], nextRef: null, isPending: false };
  const change = isTaken ? taken : { nextRef: null };

  await writeEntryChange(tx, entry, change);

  if (isTaken && entry.isPending) {
    await plan.timers.cancel(tx.wired, entry.entryID);
  }

  for (const ref of isTaken ? entry.refs : [entry.nextRef]) {
    await plan.secrets.remove(tx, ref);
  }
}
