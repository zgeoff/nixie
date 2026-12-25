import { z } from 'zod';
import { accountRefusal } from '../accounts/account-refusal.ts';

export const itemRefusal = z.object({
  kind: z.enum([
    'not-organizer',
    'cancelled',
    'not-invited',
    'other-calendar',
    'no-organizer',
    'unwritable-guest',
    'nothing-to-change',
    'shared-file',
    'trashed-file',
    'unwritable-file',
    'untrashable-file',
  ]),
});

// Why a change can't be made, before anyone is asked: no account fits, or the item doesn't take it.
export const changeRefusal = z.discriminatedUnion('kind', [...accountRefusal.options, itemRefusal]);

export type ItemRefusal = z.infer<typeof itemRefusal>;

export type ChangeRefusal = z.infer<typeof changeRefusal>;
