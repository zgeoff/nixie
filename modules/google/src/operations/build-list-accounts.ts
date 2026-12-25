import { done, isUseAllowed } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { ACCOUNT_SUBJECT_TYPE, READS_ACCOUNTS } from '../constants.ts';
import { accountFacts } from '../state/account-facts.ts';
import { permissionsSchema } from '../state/permissions-schema.ts';
import { readAccounts } from '../state/read-accounts.ts';
import { toAccountFacts } from '../state/to-account-facts.ts';
import type { Account, GoogleScope, GoogleSignIns } from '../types.ts';

const listInput = z.strictObject({});
const listedAccount = accountFacts.extend({ permissions: permissionsSchema });
const googleAnswer = z.enum(['confirmed', 'waiting', 'refused', 'unknown', 'never-asked']);

const listOutput = z.object({
  accounts: z.array(listedAccount),

  // Each account that you forgot, by what Google said when nixie ended its sign-in.
  forgotten: z.array(z.object({ googleAnswer })),
});

export function buildListAccounts(
  signIns: Pick<GoogleSignIns, 'list'>,
  readLastWorkedAtMs: (accountID: string) => number | null,
): Operation<GoogleScope, z.infer<typeof listInput>, z.infer<typeof listOutput>> {
  return {
    description:
      'Lists the Google accounts of {{ owner.name }} that are connected, each with its ID, its address, whether it is on and works, and what it may be used for: Gmail, calendar events, the list of calendars and Drive. Use it to learn which accountID to give another Google tool.',
    input: listInput,
    output: listOutput,
    impact: () => READS_ACCOUNTS,
    describe: () => ({ sentence: 'List the Google accounts', fields: [] }),
    apply: async (tx) => {
      const accounts = await readAccounts(tx);

      const listed = accounts.filter((account) =>
        isUseAllowed(tx.action.onlyUses, { type: ACCOUNT_SUBJECT_TYPE, id: account.accountID }),
      );

      const forgotten = await tx.db
        .selectFrom('google_accounts')
        .select('sign_in_ref')
        .where('event_id', 'is', null)
        .execute();

      const refs = new Set(forgotten.map((row) => row.sign_in_ref));

      const signedOut = await signIns.list(tx);

      return done({
        accounts: listed.map((account) =>
          toListedAccount(account, readLastWorkedAtMs(account.accountID)),
        ),
        forgotten: signedOut.removed
          .filter((removed) => refs.has(removed.ref))
          .map((removed) => ({
            googleAnswer: match(removed.outcome)
              .with('pending', () => 'waiting' as const)
              .with('not-attempted', () => 'never-asked' as const)
              .with('confirmed', 'refused', 'unknown', (outcome) => outcome)
              .exhaustive(),
          })),
      });
    },
  };
}

// lastWorkedAtMs is from memory, or null for an account not used since nixie started.
function toListedAccount(
  account: Account,
  lastWorkedAtMs: number | null,
): z.infer<typeof listedAccount> {
  return {
    ...toAccountFacts(account),
    lastWorkedAtMs: lastWorkedAtMs ?? account.lastWorkedAtMs,
    permissions: account.permissions,
  };
}
