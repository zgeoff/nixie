import { z } from 'zod';
import { answerBlockSchema } from './answer-block';

// `content` is in the order the model gave it. `source` names what answered, because the provider
// package sends a reasoning block back only to the same provider, API and model.
export const answerMessageSchema = z.object({
  role: z.literal('assistant'),
  content: answerBlockSchema.array(),
  source: z.object({ provider: z.string(), api: z.string(), model: z.string() }),
});

export type AnswerMessage = z.output<typeof answerMessageSchema>;
