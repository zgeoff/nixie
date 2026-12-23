import { z } from 'zod';
import { PROMPT_IDS } from '../prompt/constants.ts';

const personaBodySchema = z.object({ kind: z.literal('persona'), text: z.string() });

const overrideBodySchema = z.object({
  kind: z.literal('override'),
  prompt: z.enum(PROMPT_IDS),
  parts: z.record(z.string(), z.string()),
  template: z.string().nullable(),
});

// The persona, or the override of one prompt: one versioned item each.
export const promptBodySchema = z.discriminatedUnion('kind', [
  personaBodySchema,
  overrideBodySchema,
]);

export type PromptBody = z.infer<typeof promptBodySchema>;
