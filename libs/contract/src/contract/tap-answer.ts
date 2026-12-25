import { z } from 'zod';
import { tapRefusedWhy } from './tap-refused-why.ts';

// What an act answers when a passkey tap decides it, in place of an action's result. Neither uses up
// the press, so it is sent again under its clientActionID.
export const tapAnswer = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('needs-tap'),

    // recent takes a tap or the ten minutes after one, and every-time a tap of its own.
    level: z.enum(['recent', 'every-time']),

    // False sends the page to add a passkey first.
    hasPasskey: z.boolean(),
  }),
  z.object({
    kind: z.literal('tap-refused'),

    // wrong-key: the key beside the tap doesn't open what the act needs.
    why: z.enum([...tapRefusedWhy.options, 'wrong-key']),
  }),
]);
