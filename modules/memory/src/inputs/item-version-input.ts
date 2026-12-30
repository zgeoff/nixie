import { z } from 'zod';
import { itemIDField, versionField } from './content-fields.ts';

export const itemVersionInput = z.strictObject({ itemID: itemIDField, version: versionField });

export type ItemVersionInput = z.infer<typeof itemVersionInput>;
