import { readEntryWords } from '../state/read-entry-words.ts';
import type { Entry, FillPlan, PageView, VaultReadTx } from '../types.ts';

const NOT_TAKEN = 'The page stayed after the submit, so the site did not take the password.';

const RESET = [
  'This is your own account, so reset the password:',
  "wait for the site's mail with triggers_set, ask the site for the reset, read the mail with mail_read once it arrives, open its link, then use vault_change_password on that page.",
].join(' ');

// What to do about a password that the site did not take. An account of the assistant whose mail
// reaches it has a way back in, and any other is for you to fix. A null entry is gone.
export async function readStayedAdvice<View extends PageView>(
  tx: Pick<VaultReadTx, 'db' | 'readPayloads' | 'wired'>,
  plan: Pick<FillPlan<View>, 'ownerName' | 'readGetsMail'>,
  entry: Entry | null,
): Promise<string> {
  const canReset = await readCanReset(tx, plan, entry);

  return canReset
    ? `${NOT_TAKEN} ${RESET}`
    : `${NOT_TAKEN} Ask ${plan.ownerName} to fix the password in the vault, and do not guess another one.`;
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
