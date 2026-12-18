import { z } from 'zod';

const secretFieldsSchema = z.object({
  ref: z.string().min(1),
  version: z.number().int().positive(),
  change: z.enum(['created', 'replaced', 'withdrawn']),

  // carried onto a withdrawn version, because the version before it is erased
  isUnsure: z.boolean().optional(),
});

const secretClearSchema = z.object({ secret: secretFieldsSchema });

export type SecretClear = z.output<typeof secretFieldsSchema>;

// The structural fields a stored secret writes beside its sealed value and label, readable after an
// erasure.
export function parseSecretClear(clear: unknown, eventID: string): SecretClear {
  const parsed = secretClearSchema.safeParse(clear);

  if (!parsed.success) {
    throw new Error(`secret event ${eventID} has no secret fields in its envelope`);
  }

  return parsed.data.secret;
}
