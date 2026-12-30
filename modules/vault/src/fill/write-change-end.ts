import { writeEntryChange } from '../entry/write-entry-change.ts';
import type { Entry, VaultPlan, VaultWriteTx } from '../types.ts';

export type ChangeEnd = 'taken' | 'unsent' | 'unsure';

// Ends a change of a password. A site may fail on a page that looks like any other, so once the new
// password was typed, all of them stay until a sign-in shows which one works. The likely one is first.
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

  await writeEntryChange(tx, entry, {
    refs: [entry.nextRef, ...entry.refs],
    nextRef: null,
    isPending: false,
  });

  if (entry.isPending) {
    await plan.timers.cancel(tx.wired, entry.entryID);
  }
}
