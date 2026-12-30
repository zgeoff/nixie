import { writeEntryChange } from '../entry/write-entry-change.ts';
import type { Entry, VaultPlan, VaultWriteTx } from '../types.ts';

export type ChangeEnd = 'taken' | 'unsent' | 'unsure';

// Ends a change of a password. The new one alone stays when the site took it, which also shows that
// the account is ready. The old one alone stays when nothing was typed. Otherwise all of them stay.
export async function writeChangeEnd(
  tx: VaultWriteTx,
  plan: Pick<VaultPlan, 'secrets' | 'timers'>,
  entry: Entry,
  end: ChangeEnd,
): Promise<void> {
  if (entry.nextRef === null) {
    return;
  }

  if (end === 'unsent') {
    await writeEntryChange(tx, entry, { nextRef: null });

    // The action that made it keeps its record, so the assistant still hears how the change ended.
    await plan.secrets.remove(tx, entry.nextRef, { old: 'dropped' });

    return;
  }

  if (end === 'unsure') {
    await writeEntryChange(tx, entry, { refs: [...entry.refs, entry.nextRef], nextRef: null });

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
