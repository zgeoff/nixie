import { z } from 'zod';

// What the operations of the safe take, which the vault's own plan reads too.
export const REF = z.object({ ref: z.string() });
export const REFS = z.object({ refs: z.array(z.string()) });
export const REPLACED = z.object({ ref: z.string(), value: z.string() });
export const PAID = z.object({ entryID: z.string(), shop: z.string() });

export const NEW = z.object({
  value: z.string(),
  label: z.string(),
  lockWith: z.string().optional(),
});
