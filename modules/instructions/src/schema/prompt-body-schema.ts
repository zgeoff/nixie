import { z } from 'zod';

// Why the version was made, or null for one the user gave no reason for.
const reasonSchema = z.string().nullable();

const personaBodySchema = z.object({
  kind: z.literal('persona'),
  text: z.string(),
  agentID: z.string().exactOptional(),
  field: z.literal('instructions').exactOptional(),
  reason: reasonSchema,
});

const overrideBodySchema = z.object({
  kind: z.literal('override'),

  // Any name, because a prompt that another package brought can be gone from this nixie.
  prompt: z.string(),
  parts: z.record(z.string(), z.string()),
  template: z.string().nullable(),
  reason: reasonSchema,
});

// The persona, or the override of one prompt: one versioned item each.
export const promptBodySchema = z.discriminatedUnion('kind', [
  personaBodySchema,
  overrideBodySchema,
]);

export type PromptBody = z.infer<typeof promptBodySchema>;
