import type { HealthCheck, ReadTx, WiredReadPort } from '@heynixie/kernel';
import type { ReadAccountShortID } from '../accounts/make-short-id-read.ts';
import type { AccountMemory } from '../accounts/types.ts';
import { readAccounts } from '../state/read-accounts.ts';
import type { GoogleScope } from '../types.ts';
import { pickAccountIssues } from './pick-account-issues.ts';
import type { CheckedAccount } from './pick-account-issues.ts';

// One failure passes by itself. This many in a row, about 7 minutes of them, are worth a look.
const FAILING_TRIES = 3;

interface GoogleCheckParts {
  readonly memory: Pick<AccountMemory, 'polls' | 'retries'>;
  readonly readShortID: ReadAccountShortID;
}

// The accounts as the store holds them, with what the workers saw fail since nixie started.
export function makeCheckedAccountsRead(parts: GoogleCheckParts) {
  return async (tx: ReadTx<GoogleScope>): Promise<readonly CheckedAccount[]> => {
    const accounts = await readAccounts(tx);

    const checked: CheckedAccount[] = [];

    for (const account of accounts) {
      const tries = [parts.memory.polls, parts.memory.retries].map(
        (retries) => retries.get(account.accountID)?.tries ?? 0,
      );

      checked.push({
        accountID: account.accountID,
        shortID: await parts.readShortID(tx, account.accountID),
        isOn: account.isOn,
        state: account.state,
        keepsFailing: Math.max(...tries) >= FAILING_TRIES,
      });
    }

    return checked;
  };
}

export function createGoogleCheck(
  readChecked: WiredReadPort<[], readonly CheckedAccount[]>,
): HealthCheck {
  return {
    part: 'google',
    weight: 'advice',
    explains: ['google.poll-mail', 'google.check-accounts'],
    check: async (_signal, read) => {
      const found = await read((wired) => readChecked(wired));

      return pickAccountIssues(found);
    },
  };
}
