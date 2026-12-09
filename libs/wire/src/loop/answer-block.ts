import { z } from 'zod';
import { jsonObjectSchema } from './json-object';

// A call's ID is the provider's own, and its signature is what some providers attach to a call.
export const answerBlockSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('text'),
    text: z.string(),
    signature: z.string().exactOptional(),
  }),
  z.object({
    type: z.literal('reasoning'),
    text: z.string(),
    signature: z.string().exactOptional(),
    isRedacted: z.literal(true).exactOptional(),
  }),
  z.object({
    type: z.literal('call'),
    id: z.string(),
    name: z.string(),
    input: jsonObjectSchema,
    signature: z.string().exactOptional(),
  }),
]);

export type AnswerBlock = z.output<typeof answerBlockSchema>;
