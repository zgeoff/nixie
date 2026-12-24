import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

const secretFieldsSchema = z.object({
  ref: z.string().min(1),
  version: z.number().int().positive(),
  change: z.enum(['created', 'replaced', 'withdrawn', 'sealed', 'opened']),

  // carried onto a withdrawn version, because the version before it is erased
  isUnsure: z.boolean().optional(),

  // the key that seals this version's value
  keyID: z.string().min(1).optional(),
});

const secretClearSchema = z.object({ secret: secretFieldsSchema });

export type SecretClear = z.output<typeof secretFieldsSchema>;

// The structural fields a stored secret writes beside its sealed value and label, readable after an
// erasure.
export function parseSecretClear(eventKind: string, clear: unknown): SecretClear {
  return parseStored(eventKind, secretClearSchema, clear).secret;
}
