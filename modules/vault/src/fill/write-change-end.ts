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

  if (!isTaken) {
    await writeEntryChange(tx, entry, { nextRef: null });

    // The action that made it keeps its record, so the assistant still hears how the change ended.
    await plan.secrets.remove(tx, entry.nextRef, { old: 'dropped' });

    return;
  }

  await writeEntryChange(tx, entry, { refs: [entry.nextRef], nextRef: null, isPending: false });

  if (entry.isPending) {
    await plan.timers.cancel(tx.wired, entry.entryID);
  }

  for (const ref of entry.refs) {
    await plan.secrets.remove(tx, ref);
  }
}
