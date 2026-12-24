import { field } from '@heynixie/kernel';
import { z } from 'zod';
import {
  DEFAULT_RECALL_LIMIT,
  MAX_NAMED_ITEMS,
  MAX_QUERY_LENGTH,
  MAX_RECALL_LIMIT,
  MEMORY_SUBJECTS,
} from '../constants.ts';

// With neither query nor itemIDs, recall lists the newest items.
export const recallInput = z
  .strictObject({
    query: z
      .string()
      .max(MAX_QUERY_LENGTH, {
        error: `set query to text of at most ${MAX_QUERY_LENGTH} characters`,
      })
      .optional()
      .describe(
        'What to look for, such as "when the library closes". It matches by words and by meaning, among items in use. Leave it out to list the newest items.',
      ),
    itemIDs: z
      .array(field.id('memory.item'))
      .min(1)
      .max(MAX_NAMED_ITEMS, {
        error: `set itemIDs to a list of at most ${MAX_NAMED_ITEMS} IDs`,
      })
      .optional()
      .describe(
        "The items to read, in the order you want them, retired ones too. missing lists any that can't be read. Pass query or itemIDs, not both.",
      ),
    subjects: z
      .array(z.enum(MEMORY_SUBJECTS))
      .min(1)
      .optional()
      .describe(
        'Only items of these subjects: owner, shared or self. Leave it out for every subject. It has no effect with itemIDs.',
      ),
    includeRetired: z
      .boolean()
      .optional()
      .describe('true lists retired items too. It works only when you list with no query.'),
    includeHistory: z
      .boolean()
      .optional()
      .describe(
        'true adds every earlier version of each item. Leave it out for the current version only.',
      ),
    limit: z
      .int()
      .min(1)
      .max(MAX_RECALL_LIMIT, { error: `set limit to a whole number from 1 to ${MAX_RECALL_LIMIT}` })
      .optional()
      .describe(
        `The most items to return, up to ${MAX_RECALL_LIMIT}. Leave it out for ${DEFAULT_RECALL_LIMIT}.`,
      ),
  })
  .refine((input) => input.query === undefined || input.itemIDs === undefined, {
    error: 'send either query or itemIDs, not both',
  });

export type RecallInput = z.infer<typeof recallInput>;
