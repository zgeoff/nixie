import { z } from 'zod';
import { MAX_GIVEN_ITEMS, MAX_QUERY_LENGTH } from '../constants.ts';
import { sliceCodePoints } from '../utils/slice-code-points.ts';

// A turn's text longer than a query keeps its end, which is the newest part of the turn. given
// holds the shown items of every memory line the model's next request still carries.
export const contextInput = z.strictObject({
  threadID: z.string().min(1).describe('The thread the turn belongs to.'),
  opens: z.boolean().describe('Whether a transcript opens now, so the index comes too.'),
  text: z
    .string()
    .transform((text) => sliceCodePoints(text, -MAX_QUERY_LENGTH))
    .describe('The text of the turn.'),
  given: z
    .array(z.string())
    .max(MAX_GIVEN_ITEMS)
    .describe('The marks of the memory the next request still carries.'),
  toldSeq: z
    .int()
    .min(0)
    .optional()
    .describe('How far in the log the thread was told of changes. Leave it out for no news.'),
  relatedTo: z
    .string()
    .transform((text) => sliceCodePoints(text, 0, MAX_QUERY_LENGTH))
    .optional()
    .describe("What the step's changes said, to find the items that bear on them."),
});

export type ContextInput = z.infer<typeof contextInput>;
