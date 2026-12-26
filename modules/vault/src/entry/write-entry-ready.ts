import type { Entry, VaultPlan, VaultWriteTx } from '../types.ts';
import { writeEntryChange } from './write-entry-change.ts';

// Ends pending for an entry that a site has taken. It changes nothing for any other.
export async function writeEntryReady(
  tx: Pick<VaultWriteTx, 'append' | 'wired'>,
  plan: Pick<VaultPlan, 'timers'>,
  entry: Entry,
): Promise<void> {
  if (entry.isPending) {
    await writeEntryChange(tx, entry, { isPending: false });

    await plan.timers.cancel(tx.wired, entry.entryID);
  }
}
