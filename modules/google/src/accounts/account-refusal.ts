import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { ACCOUNT_SUBJECT_TYPE, PERMISSIONS } from '../constants.ts';

const accountID = field.id(ACCOUNT_SUBJECT_TYPE);
const choice = z.object({ accountID, address: field.outsideText() });

// Why a tool of any of the three services did nothing. A read of a mail adds the last two.
export const accountRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no-account') }),
  z.object({
    kind: z.literal('choose-account'),
    accounts: z.array(choice),
  }),
  z.object({ kind: z.literal('account-off'), accountID }),
  z.object({ kind: z.literal('sign-in-again'), accountID }),
  z.object({
    kind: z.literal('not-granted'),
    accountID,
    permission: z.enum(PERMISSIONS),
    why: z.enum(['left-out', 'api-off']),
  }),
  z.object({ kind: z.literal('unknown-item') }),
  z.object({ kind: z.literal('mixed-accounts') }),
  z.object({ kind: z.literal('no-part') }),
  z.object({ kind: z.literal('no-conversation') }),
]);

export type AccountRefusal = z.infer<typeof accountRefusal>;
