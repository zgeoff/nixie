import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import type { NewsDesk } from '../accounts/types.ts';
import { ACCOUNT_SUBJECT_TYPE, TOKEN_ORIGIN } from '../constants.ts';
import { readAccount } from '../state/read-account.ts';
import type { GoogleScope, GoogleSignIns } from '../types.ts';
import { accountInput } from './account-input.ts';
import { NO_ACCOUNT_WORDS, noAccount } from './no-account.ts';

// Ends the sign-in, which tells Google, and erases what nixie holds of the account in the same commit.
export function buildForgetAccount(
  signIns: Pick<GoogleSignIns, 'remove'>,
  desk: Pick<NewsDesk, 'tell'>,
): Operation<GoogleScope, z.infer<typeof accountInput>, null, z.infer<typeof noAccount>> {
  return {
    description:
      "Forgets a Google account: ends nixie's sign-in at Google, and erases the account and what nixie saved of its mail, events and files.",
    input: accountInput,
    output: z.null(),
    refusal: noAccount,
    describeRefusal: () => NO_ACCOUNT_WORDS,
    check: async (input, tx) => {
      const account = await readAccount(tx, input.accountID);

      return account === null ? refuse({ kind: 'no-account' as const }) : undefined;
    },
    impact: (input) => ({
      changesData: true,
      undoable: false,
      destinations: [],
      contacts: [TOKEN_ORIGIN],
      widensAccess: false,
      uses: [{ type: ACCOUNT_SUBJECT_TYPE, id: input.accountID }],
    }),
    describe: async (input, tx) => {
      const account = await readAccount(tx, input.accountID);

      return {
        sentence: 'Forget a Google account',
        fields: account === null ? [] : [{ label: 'Account', value: account.address }],
      };
    },
    apply: async (tx, input) => {
      const account = await readAccount(tx, input.accountID);

      if (account === null) {
        return refuse({ kind: 'no-account' as const });
      }

      await signIns.remove(tx, account.signInRef);
      await tx.forget({ type: ACCOUNT_SUBJECT_TYPE, id: account.accountID });

      await desk.tell(tx, `forgotten/${tx.newID()}`, {
        event: 'forgotten',
        accountID: null,
        state: 'working',
        why: null,
        brokenSinceMs: null,
        lastWorkedAtMs: null,
        endsAtMs: null,
        permissions: [],
        failedCalls: 0,
        missedRuns: 0,
        address: null,
      });

      return done(null);
    },
  };
}
