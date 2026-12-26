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
    all: z.literal(true).describe('Forget everything at once unless startedAtMs is supplied.'),
    startedAtMs: z
      .int()
      .min(0)
      .nullish()
      .describe(
        'Pass null to forget one item, then pass the first answer’s startedAtMs until none are left.',
      ),
  }),
]);

export type ForgetInput = z.infer<typeof forgetInput>;

export type ShownItem = z.infer<typeof shownItem>;
