import { z } from 'zod';

export const erasableKindSchema = z.enum([
  'memory_item',
  'moment',
  'note',
  'record',
  'image',
  'conversation',
  'credential',
  'text',
  'expiry',
  'vault_entry',
]);

export type ErasableKind = z.infer<typeof erasableKindSchema>;
