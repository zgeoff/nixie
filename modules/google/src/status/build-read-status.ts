import { done, isUseAllowed } from '@heynixie/kernel';
import type { ApplyTx, Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { ENDING_MS } from '../accounts/write-signed-in.ts';
import { ACCOUNT_SUBJECT_TYPE, READS_ACCOUNTS, RUN_TOLD_KIND } from '../constants.ts';
import { accountFacts } from '../state/account-facts.ts';
import { readAccounts } from '../state/read-accounts.ts';
import { toAccountFacts } from '../state/to-account-facts.ts';
import type { Account, GoogleOptions, GoogleScope } from '../types.ts';

const statusInput = z.strictObject({});

// isNew: this stretch of background work hears of the account for the first time. isPastEnd: the time at
// which its sign-in ends is over.
const statusAccount = accountFacts.extend({ isNew: z.boolean(), isPastEnd: z.boolean() });

export const statusOutput = z.object({ accounts: z.array(statusAccount) });

// Reads the accounts that are broken, off or about to end, of those that the work may use. A stretch of
// background work counts as told of each one once.
export function buildReadStatus(
  options: Pick<GoogleOptions, 'runType'>,
): Operation<GoogleScope, z.infer<typeof statusInput>, z.infer<typeof statusOutput>> {
  return {
    description: 'Reads which Google accounts are broken, turned off or about to end.',
    input: statusInput,
    output: statusOutput,
    recordsUse: [RUN_TOLD_KIND],
    impact: () => READS_ACCOUNTS,
    describe: () => ({ sentence: 'Read how the Google accounts are', fields: [] }),
    apply: async (tx) => {
      const every = await readAccounts(tx);

      const accounts = every.filter(
        (account) =>
          isWorthTelling(account, tx.nowMs) &&
          isUseAllowed(tx.action.onlyUses, { type: ACCOUNT_SUBJECT_TYPE, id: account.accountID }),
      );

      const run = tx.action.cause.find((subject) => subject.type === options.runType);
      const fresh = run === undefined ? new Set<string>() : await writeTold(tx, run.id, accounts);

      return done({
        accounts: accounts.map((account) => toStatusAccount(account, fresh, tx.nowMs)),
      });
    },
  };
}

function isWorthTelling(account: Account, nowMs: number): boolean {
  const isEnding = account.endsAtMs !== null && account.endsAtMs - nowMs <= ENDING_MS;

  return !account.isOn || account.state !== 'working' || isEnding;
}

// Returns the accounts that the run hadn't heard about.
async function writeTold(
  tx: Pick<ApplyTx<GoogleScope, never>, 'append' | 'db'>,
  runID: string,
  accounts: readonly Account[],
): Promise<ReadonlySet<string>> {
  const rows = await tx.db
    .selectFrom('google_told_runs')
    .select('account_id')
    .where('run_id', '=', runID)
    .execute();

  const told = new Set(rows.map((row) => row.account_id));

  const fresh = accounts.filter((account) => !told.has(account.accountID));

  for (const account of fresh) {
    await tx.append({
      kind: RUN_TOLD_KIND,
      subject: { type: ACCOUNT_SUBJECT_TYPE, id: account.accountID },
      clear: { runID, isBroken: account.isOn && account.state !== 'working' },
    });
  }

  return new Set(fresh.map((account) => account.accountID));
}

function toStatusAccount(
  account: Account,
  fresh: ReadonlySet<string>,
  nowMs: number,
): z.infer<typeof statusAccount> {
  return {
    ...toAccountFacts(account),
    isNew: fresh.has(account.accountID),
    isPastEnd: account.endsAtMs !== null && account.endsAtMs <= nowMs,
  };
}
