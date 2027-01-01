import { z } from 'zod';
import { MAX_FORGOTTEN_ITEMS, MEMORY_ITEM_TYPE } from '../constants.ts';
import { itemIDField, versionField } from './content-fields.ts';

const shownItem = z.strictObject({
  itemID: itemIDField,
  version: versionField,
  state: z.enum(['active', 'retired']).describe('The state that the page showed.'),
});

const items = z
  .array(shownItem)
  .min(1)
  .max(MAX_FORGOTTEN_ITEMS, {
    error: `set items to at most ${MAX_FORGOTTEN_ITEMS} items`,
  })
  .describe('The items to forget, each with the version and state you read.');

const all = z.literal(true).describe('Forget every memory item.');

const startedAtMs = z
  .int()
  .min(0)
  .nullish()
  .describe(
    'Pass null to forget one item, then pass the first answer’s startedAtMs until none are left.',
  );

export const memoryInventory = z.strictObject({
  active: z.hash('sha256'),
  retired: z.hash('sha256'),
});

const expectedInventory = memoryInventory
  .optional()
  .describe(
    'For all, pass the inventories from memory.list for active and retired with includeInventory true and no whose filter. Pass left.inventory on each subsequent call. A change to the caller’s own items stops the forget.',
  );

const forgetChoice = z.union([
  z.strictObject({
    items,
  }),
  z.strictObject({
    all,
    startedAtMs,
    expectedInventory,
  }),
]);

const shownInput = shownItem.extend({
  itemID: z.string().meta({ field: 'id', subjectType: MEMORY_ITEM_TYPE }),
});

export const forgetInput = z
  .strictObject({
    items: z
      .array(shownInput)
      .optional()
      .describe('The items to forget, each with the version and state you read.'),
    all: all.optional().describe('Forget every memory item. Leave it out when you give items.'),
    startedAtMs,
    expectedInventory,
  })
  .pipe(forgetChoice);

export type ForgetInput = z.infer<typeof forgetInput>;

export type ShownItem = z.infer<typeof shownItem>;
