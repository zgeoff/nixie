import { z } from 'zod';
import { itemIDField, versionField } from './content-fields.ts';

export const itemVersionInput = z.strictObject({ itemID: itemIDField, version: versionField });

export type ItemVersionInput = z.infer<typeof itemVersionInput>;

export const pinInput = z.strictObject({
  itemID: itemIDField,
  version: versionField,
  isPinned: z
    .boolean({ error: 'set isPinned to true to pin the item, or false to unpin it' })
    .describe('true to pin the item, false to unpin it.'),
});

export type PinInput = z.infer<typeof pinInput>;
