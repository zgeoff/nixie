import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const issuedCodeOutput = z.object({
  kind: z.literal('issued'),
  code: z.string(),
  expiresAtMs: field.time(),
});
