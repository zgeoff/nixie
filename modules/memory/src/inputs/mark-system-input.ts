import { z } from 'zod';
import { MAX_FORGOTTEN_ITEMS } from '../constants.ts';
import { itemIDField, versionField } from './content-fields.ts';

export const markSystemInput = z.strictObject({
  items: z
    .array(z.strictObject({ itemID: itemIDField, version: versionField }))
    .min(1)
    .max(MAX_FORGOTTEN_ITEMS, { error: `set items to at most ${MAX_FORGOTTEN_ITEMS} items` })
    .describe('The items to mark, each with the version you read.'),
  isSystem: z
    .boolean()
    .describe(
      'true lets every agent see them. false makes them agent level again, which only the agent that made an item, or {{ owner.name }}, can do.',
    ),
});

export type MarkSystemInput = z.infer<typeof markSystemInput>;
