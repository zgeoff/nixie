import type { PartIssue, PartReport } from '@heynixie/kernel';
import type { AccountState } from '../types.ts';

export interface CheckedAccount {
  readonly accountID: string;

  // Names the account on a lock screen, where its address would say too much.
  readonly shortID: string;
  readonly isOn: boolean;
  readonly state: AccountState;

  // Whether a worker failed it many times in a row, though its sign-in works.
  readonly keepsFailing: boolean;
}

// One issue for each account that is on and doesn't work.
export function pickAccountIssues(accounts: readonly CheckedAccount[]): PartReport {
  const [first, ...rest] = accounts.flatMap((account) => {
    const issue = account.isOn ? buildIssue(account) : null;

    return issue === null ? [] : [issue];
  });

  return first === undefined ? { isReady: true } : { isReady: false, issues: [first, ...rest] };
}

function buildIssue(account: CheckedAccount): PartIssue | null {
  const name = `The Google account ${account.shortID}`;

  if (account.state === 'ended') {
    return { key: account.accountID, text: `${name} needs a new sign-in.`, needsUser: true };
  }

  if (account.state === 'failing') {
    return { key: account.accountID, text: `${name} stopped working.`, needsUser: false };
  }

  return account.keepsFailing
    ? { key: account.accountID, text: `${name} keeps failing.`, needsUser: false }
    : null;
}
