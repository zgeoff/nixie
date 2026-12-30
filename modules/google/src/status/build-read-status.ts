import { done, isUseAllowed } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { ENDING_MS } from '../accounts/write-signed-in.ts';
import { ACCOUNT_SUBJECT_TYPE, READS_ACCOUNTS } from '../constants.ts';
import { accountFacts } from '../state/account-facts.ts';
import { readAccounts } from '../state/read-accounts.ts';
import { toAccountFacts } from '../state/to-account-facts.ts';
import type { Account, GoogleScope } from '../types.ts';

const statusInput = z.strictObject({});
const statusAccount = accountFacts.extend({ isPastEnd: z.boolean() });

export const statusOutput = z.object({ accounts: z.array(statusAccount) });

// Reads the accounts that are broken, off or about to end, of those that the thread may use.
export function buildReadStatus(): Operation<
  GoogleScope,
  z.infer<typeof statusInput>,
  z.infer<typeof statusOutput>
> {
  return {
    description: 'Reads which Google accounts are broken, turned off or about to end.',
    input: statusInput,
    output: statusOutput,
    impact: () => READS_ACCOUNTS,
    describe: () => ({ sentence: 'Read how the Google accounts are', fields: [] }),
    apply: async (tx) => {
      const every = await readAccounts(tx);

      const accounts = every.filter(
        (account) =>
          isWorthTelling(account, tx.nowMs) &&
          isUseAllowed(tx.action.onlyUses, { type: ACCOUNT_SUBJECT_TYPE, id: account.accountID }),
      );

      return done({
        accounts: accounts.map((account) => toStatusAccount(account, tx.nowMs)),
      });
    },
  };
}

function isWorthTelling(account: Account, nowMs: number): boolean {
  const isEnding = account.endsAtMs !== null && account.endsAtMs - nowMs <= ENDING_MS;

  return !account.isOn || account.state !== 'working' || isEnding;
}

function toStatusAccount(account: Account, nowMs: number): z.infer<typeof statusAccount> {
  return {
    ...toAccountFacts(account),
    isPastEnd: account.endsAtMs !== null && account.endsAtMs <= nowMs,
  };
}
