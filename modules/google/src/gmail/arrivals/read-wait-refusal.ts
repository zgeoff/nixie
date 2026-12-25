import { toSentenceStart } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import { describeAccountRefusal } from '../../accounts/describe-account-refusal.ts';
import { readAccounts } from '../../state/read-accounts.ts';
import type { Account, GoogleScope } from '../../types.ts';
import type { MailMatch } from './mail-match.ts';
import { readWaitSubjects } from './read-wait-subjects.ts';

// Why no mail could wake a wait, in a sentence that says what to change, or null. It names no account
// that is not in the match, because nobody here knows which ones the waiter may hear of.
export async function readWaitRefusal(
  tx: ReadTx<GoogleScope>,
  match: MailMatch,
  ownerName: string,
): Promise<string | null> {
  const subjects = await readWaitSubjects(tx, match);

  if (subjects.some((subject) => subject.accountID === null)) {
    return 'nixie knows no such mail or thread, or it was forgotten. Find it again with gmail_search.';
  }

  const accountIDs = new Set([
    ...subjects.flatMap((subject) => subject.accountID ?? []),
    ...(match.accountID === undefined ? [] : [match.accountID]),
  ]);

  if (accountIDs.size > 1) {
    return 'The mail or the thread belongs to another account than accountID names.';
  }

  const every = await readAccounts(tx);

  const [named] = accountIDs;

  if (named !== undefined) {
    const account = every.find((one) => one.accountID === named);

    return account === undefined
      ? 'No such Google account is connected. google_list_accounts lists the ones that are.'
      : describeUnfit(account, ownerName);
  }

  const fitting = every.filter((account) => describeUnfit(account, ownerName) === null);

  if (fitting.length > 1) {
    return 'Several Google accounts get mail, so name one with accountID. google_list_accounts lists them.';
  }

  const [first] = every;

  if (first === undefined) {
    return `No Google account is connected. ${toSentenceStart(ownerName)} can connect one on the Google page, at /google.`;
  }

  return fitting.length === 1
    ? null
    : describeUnfit(every.find((account) => account.isOn) ?? first, ownerName);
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
