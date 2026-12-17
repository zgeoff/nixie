import { z } from 'zod';
import { itemField, versionField } from './content-fields.ts';

export const itemVersionInput = z.strictObject({ item: itemField, version: versionField });

export type ItemVersionInput = z.infer<typeof itemVersionInput>;

export const pinInput = z.strictObject({
  item: itemField,
  version: versionField,
  isPinned: z
    .boolean({ error: 'set isPinned to true to pin the item, or false to unpin it' })
    .describe('true to pin the item, false to unpin it.'),
});

export type PinInput = z.infer<typeof pinInput>;
