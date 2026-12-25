import { z } from 'zod';
import { MAX_GIVEN_ITEMS, MAX_ID_LENGTH, MAX_QUERY_LENGTH } from '../constants.ts';

const itemID = z.string().min(1).max(MAX_ID_LENGTH);

// Version 0 says that the thread was told that the item is pinned no more. isUnread: the thread was told that the item's words would not open, and reads none of them.
const toldPin = z.strictObject({
  itemID,
  version: z.int().min(0),
  isUnread: z.literal(true).optional(),
});

// A turn's text longer than a query keeps its end, which is the newest part of the turn. given
// holds the shown items of every memory line the model's next request still carries. told has no limit, since
// a pin left out of it would be told again on every turn.
export const contextInput = z.strictObject({
  threadID: z.string().min(1).describe('The thread the turn belongs to.'),
  epoch: z
    .string()
    .min(1)
    .describe('What names the transcript: it changes when the thread drops its earlier context.'),
  opens: z.boolean().describe('Whether a transcript opens now, so the index comes too.'),
  text: z
    .string()
    .transform((text) => text.slice(-MAX_QUERY_LENGTH))
    .describe('The text of the turn.'),
  given: z
    .array(z.string())
    .max(MAX_GIVEN_ITEMS)
    .describe('The marks of the memory the next request still carries.'),
  told: z
    .array(toldPin)
    .optional()
    .describe(
      'The pinned items the next request tells of, each at the version it shows, or at 0 for one that is pinned no more.',
    ),
  toldSeq: z
    .int()
    .min(0)
    .optional()
    .describe('How far in the log the thread was told of changes. Leave it out for no news.'),
  relatedTo: z
    .string()
    .transform((text) => text.slice(0, MAX_QUERY_LENGTH))
    .optional()
    .describe("What the step's changes said, to find the items that bear on them."),
});

export type ContextInput = z.infer<typeof contextInput>;

export type ToldPin = z.infer<typeof toldPin>;
