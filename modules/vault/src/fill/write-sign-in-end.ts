import { writeEntryChange } from '../entry/write-entry-change.ts';
import { writeEntryReady } from '../entry/write-entry-ready.ts';
import type { Entry, VaultPlan, VaultWriteTx } from '../types.ts';
import { hasLeftForm, hasSentPassword } from './fill-result.ts';
import type { PressedFill } from './run-fill-attempt.ts';

// Ends a sign-in with an entry as it was typed. Of several passwords, the typed one alone stays once
// the page moved on and asks for none, and the next one is typed next time when the page still asks.
export async function writeSignInEnd(
  tx: VaultWriteTx,
  plan: Pick<VaultPlan, 'secrets' | 'timers'>,
  entry: Entry,
  sent: PressedFill,
): Promise<void> {
  const [typed, ...others] = entry.refs;

  if (typed === undefined || others.length === 0 || !hasSentPassword(sent)) {
    if (hasLeftForm(sent)) {
      await writeEntryReady(tx, plan, entry);
    }

    return;
  }

  if (sent.hasPasswordField) {
    await writeEntryChange(tx, entry, { refs: [...others, typed] });

    return;
  }

  // A page that stayed may show its answer later, so nothing is erased on its word.
  if (!sent.hasMoved) {
    await writeEntryReady(tx, plan, entry);

    return;
  }

  await writeEntryChange(tx, entry, { refs: [typed], isPending: false });

  if (entry.isPending) {
    await plan.timers.cancel(tx.wired, entry.entryID);
  }

  for (const ref of others) {
    await plan.secrets.remove(tx, ref);
  }
}
