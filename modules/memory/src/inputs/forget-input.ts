import { z } from 'zod';
import { MAX_FORGOTTEN_ITEMS } from '../constants.ts';
import { itemIDField, versionField } from './content-fields.ts';

const shownItem = z.strictObject({
  itemID: itemIDField,
  version: versionField,
  state: z.enum(['active', 'retired']).describe('The state that the page showed.'),
});

export const forgetInput = z.union([
  z.strictObject({
    items: z
      .array(shownItem)
      .min(1)
      .max(MAX_FORGOTTEN_ITEMS, {
        error: `set items to at most ${MAX_FORGOTTEN_ITEMS} items`,
      })
      .describe('The items to forget, each as the page showed it.'),
  }),
  z.strictObject({
    all: z
      .literal(true)
      .describe('true forgets the oldest item. Call it again until the answer has none left.'),
    startedAtMs: z
      .int()
      .min(0)
      .optional()
      .describe(
        'The startedAtMs of the first answer, which keeps what was remembered since. Leave it out for the first call.',
      ),
  }),
]);

export type ForgetInput = z.infer<typeof forgetInput>;

export type ShownItem = z.infer<typeof shownItem>;
