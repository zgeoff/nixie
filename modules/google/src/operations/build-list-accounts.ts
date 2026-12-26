import { done, isUseAllowed } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { ReadAccountShortID } from '../accounts/make-short-id-read.ts';
import { ACCOUNT_SUBJECT_TYPE, READS_ACCOUNTS } from '../constants.ts';
import { accountFacts } from '../state/account-facts.ts';
import { permissionsSchema } from '../state/permissions-schema.ts';
import { readAccounts } from '../state/read-accounts.ts';
import { toAccountFacts } from '../state/to-account-facts.ts';
import type { GoogleScope, GoogleSignIns } from '../types.ts';

const listInput = z.strictObject({});

const listedAccount = accountFacts.extend({
  // The ID that the assistant reads for it, which the page and the health of nixie show.
  shortID: z.string(),
  permissions: permissionsSchema,
});

const googleAnswer = z.enum(['confirmed', 'waiting', 'refused', 'unknown', 'never-asked']);

const listOutput = z.object({
  accounts: z.array(listedAccount),

  // Each account that you forgot, by what Google said when nixie ended its sign-in.
  forgotten: z.array(z.object({ googleAnswer })),
});

interface ListParts {
  readonly signIns: Pick<GoogleSignIns, 'list'>;
  readonly readShortID: ReadAccountShortID;

  // From memory, or null for an account not used since nixie started.
  readonly readLastWorkedAtMs: (accountID: string) => number | null;
}

export function buildListAccounts(
  parts: ListParts,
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

      const listed: z.infer<typeof listedAccount>[] = [];

      for (const account of accounts) {
        const subject = { type: ACCOUNT_SUBJECT_TYPE, id: account.accountID };

        if (isUseAllowed(tx.action.onlyUses, subject)) {
          const shortID = await parts.readShortID(tx, account.accountID);

          listed.push({
            ...toAccountFacts(account),
            shortID,
            lastWorkedAtMs: parts.readLastWorkedAtMs(account.accountID) ?? account.lastWorkedAtMs,
            permissions: account.permissions,
          });
        }
      }

      const forgotten = await tx.db
        .selectFrom('google_accounts')
        .select('sign_in_ref')
        .where('event_id', 'is', null)
        .execute();

      const refs = new Set(forgotten.map((row) => row.sign_in_ref));

      const signedOut = await parts.signIns.list(tx);

      return done({
        accounts: listed,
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
