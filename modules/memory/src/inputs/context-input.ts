import { z } from 'zod';
import { MAX_GIVEN_MARKS, MAX_ID_LENGTH, MAX_QUERY_LENGTH } from '../constants.ts';

// A turn's text longer than a query keeps its end, which is the newest part of the turn. given
// holds the marks of every memory line the model's next request still carries.
export const contextInput = z.strictObject({
  threadID: z.string().min(1).max(MAX_ID_LENGTH).describe('The thread the turn belongs to.'),
  text: z
    .string()
    .transform((text) => text.slice(-MAX_QUERY_LENGTH))
    .describe('The text of the turn.'),
  given: z
    .array(z.string())
    .max(MAX_GIVEN_MARKS)
    .describe('The marks of the memory the next request still carries.'),
});

export type ContextInput = z.infer<typeof contextInput>;
