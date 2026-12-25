import type { ReadTx } from '@heynixie/kernel';
import { describeAccountRefusal } from '../../accounts/describe-account-refusal.ts';
import { readAccounts } from '../../state/read-accounts.ts';
import type { Account, GoogleScope } from '../../types.ts';
import type { MailMatch } from './mail-match.ts';
import { readWaitSubjects } from './read-wait-subjects.ts';

// Why no mail could wake a wait, in a sentence that says what to change, or null.
export async function readWaitRefusal(
  tx: ReadTx<GoogleScope>,
  match: MailMatch,
  ownerName: string,
): Promise<string | null> {
  const subjects = await readWaitSubjects(tx, match);

  if (subjects.some((subject) => subject.accountID === null)) {
    return 'nixie knows no such mail or thread, or it was forgotten. Find it again with gmail_search.';
  }

  if (subjects.some((subject) => subject.accountID !== match.accountID)) {
    return 'The mail or the thread belongs to another account than accountID names.';
  }

  const accounts = await readAccounts(tx);

  const account = accounts.find((one) => one.accountID === match.accountID);

  return account === undefined
    ? 'No such Google account is connected. google_list_accounts lists the ones that are.'
    : describeUnfit(account, ownerName);
}

function describeUnfit(account: Account, ownerName: string): string | null {
  const accountID = account.accountID;

  if (!account.isOn) {
    return describeAccountRefusal({ kind: 'account-off', accountID }, ownerName);
  }

  if (account.state === 'ended') {
    return describeAccountRefusal({ kind: 'sign-in-again', accountID }, ownerName);
  }

  const gmail = account.permissions.gmail;

  return gmail === 'granted'
    ? null
    : describeAccountRefusal(
        { kind: 'not-granted', accountID, permission: 'gmail', why: gmail },
        ownerName,
      );
}
