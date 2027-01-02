import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import type { BreakParts } from '../accounts/types.ts';
import { writeEndedAccounts } from '../accounts/write-ended-accounts.ts';
import { ACCOUNT_KINDS, ACCOUNT_SUBJECT_TYPE } from '../constants.ts';
import { readAccount } from '../state/read-account.ts';
import type { GoogleScope } from '../types.ts';
import { accountInput } from './account-input.ts';
import { NO_ACCOUNT_WORDS, noAccount } from './no-account.ts';

const TURN_WORDS = {
  off: {
    description:
      'Turns a Google account off. nixie sends its next request to none of its services, and keeps the sign-in and the waits.',
    sentence: 'Turn a Google account off',
  },
  on: {
    description: 'Turns a Google account on again, with the sign-in that nixie kept.',
    sentence: 'Turn a Google account on',
  },
} as const;

// google.turn-off and google.turn-on. An account that stands so already changes nothing.
export function buildTurnAccount(
  to: 'off' | 'on',
  parts: BreakParts,
): Operation<GoogleScope, z.infer<typeof accountInput>, null, z.infer<typeof noAccount>> {
  const words = TURN_WORDS[to];

  return {
    description: words.description,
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
      undoable: true,
      destinations: [],
      widensAccess: false,
      uses: [{ type: ACCOUNT_SUBJECT_TYPE, id: input.accountID }],
    }),
    describe: async (input, tx) => {
      const account = await readAccount(tx, input.accountID);

      return {
        sentence: words.sentence,
        fields: account === null ? [] : [{ label: 'Account', value: account.address }],
      };
    },
    apply: async (tx, input) => {
      const account = await readAccount(tx, input.accountID);

      if (account === null) {
        return refuse({ kind: 'no-account' as const });
      }

      if (account.isOn === (to === 'on')) {
        return done(null);
      }

      // While the account is still off, so an end that came meanwhile is noted once.
      if (to === 'on') {
        await writeEndedAccounts(tx, parts);
      }

      await tx.append({
        kind: ACCOUNT_KINDS.changed,
        subject: { type: ACCOUNT_SUBJECT_TYPE, id: account.accountID },
        clear: { now: to, why: null, lastWorkedAtMs: null },
      });

      return done(null);
    },
  };
}
