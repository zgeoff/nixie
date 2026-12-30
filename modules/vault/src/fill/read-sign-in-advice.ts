import { readEntryWords } from '../state/read-entry-words.ts';
import type { Entry, FillPlan, PageView, VaultReadTx } from '../types.ts';
import { hasLeftForm, hasSentPassword } from './fill-result.ts';
import type { PressedFill } from './run-fill-attempt.ts';

const RESET =
  "reset it, because this is your own account: wait for the site's mail with triggers_set, ask the site for the reset, read the mail with mail_read once it arrives, open its link, then use vault_change_password on that page.";

// What to do when nixie can't tell that the site took what was typed, or null. An account of the
// assistant whose mail reaches it has a way back in, and any other is for you to fix. A null entry is
// gone, or changed since its password was typed.
export async function readSignInAdvice<View extends PageView>(
  tx: Pick<VaultReadTx, 'db' | 'readPayloads' | 'wired'>,
  plan: Pick<FillPlan<View>, 'ownerName' | 'readGetsMail'>,
  entry: Entry | null,
  sent: PressedFill,
): Promise<string | null> {
  if (!hasSentPassword(sent)) {
    return sent.hasMoved ? null : 'Only the username was sent. Read the page again.';
  }

  const count = entry?.refs.length ?? 0;

  if (hasLeftForm(sent) && (count < 2 || !sent.hasPasswordField)) {
    return null;
  }

  const canReset = await readCanReset(tx, plan, entry);

  const fix = canReset
    ? RESET
    : `ask ${plan.ownerName} to fix the password in the vault, and do not guess another one.`;

  return count < 2
    ? `The page stayed after the submit and still asks for a password, so nixie can’t tell whether the site took it. Read the page. If the site refused the password, ${fix}`
    : `The page still asks for a password. The vault keeps ${count} passwords for this account until a sign-in shows which one works. Read the page, and if the site refused this one, use vault_sign_in again, which types the next one. If the site refuses all ${count}, ${fix}`;
}

async function readCanReset<View extends PageView>(
  tx: Pick<VaultReadTx, 'db' | 'readPayloads' | 'wired'>,
  plan: Pick<FillPlan<View>, 'readGetsMail'>,
  entry: Entry | null,
): Promise<boolean> {
  if (entry?.isAssistantOwned !== true) {
    return false;
  }

  const all = await readEntryWords(tx, [entry.entryID]);

  const words = all.get(entry.entryID);

  return words !== undefined && plan.readGetsMail(tx.wired, words.username);
}
