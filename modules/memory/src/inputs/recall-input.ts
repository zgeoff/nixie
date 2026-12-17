import { meaning } from '@heynixie/kernel';
import { z } from 'zod';
import {
  DEFAULT_RECALL_LIMIT,
  MAX_NAMED_ITEMS,
  MAX_QUERY_LENGTH,
  MAX_RECALL_LIMIT,
  MEMORY_SUBJECTS,
} from '../constants.ts';

// With neither query nor items, recall lists the newest items.
export const recallInput = z
  .strictObject({
    query: z
      .string()
      .max(MAX_QUERY_LENGTH, {
        error: `set query to text of at most ${MAX_QUERY_LENGTH} characters`,
      })
      .optional()
      .describe(
        'What to look for, such as "when the library closes". Leave it out to list the newest items.',
      ),
    items: z
      .array(meaning.id('memory.item'))
      .min(1)
      .max(MAX_NAMED_ITEMS, {
        error: `set items to a list of at most ${MAX_NAMED_ITEMS} item IDs or short IDs`,
      })
      .optional()
      .describe(
        'Item IDs or short IDs to read, in the order you want them. Send either query or items.',
      ),
    subjects: z
      .array(z.enum(MEMORY_SUBJECTS))
      .min(1)
      .optional()
      .describe('Keep only items of these subjects. Leave it out for every subject.'),
    includeRetired: z
      .boolean()
      .optional()
      .describe('List retired items too. Leave it out to list only items in use.'),
    includeHistory: z
      .boolean()
      .optional()
      .describe(
        'Add every earlier version of each item. Leave it out for the current version only.',
      ),
    limit: z
      .int()
      .min(1)
      .max(MAX_RECALL_LIMIT, { error: `set limit to a whole number from 1 to ${MAX_RECALL_LIMIT}` })
      .optional()
      .describe(`The most items to return. Leave it out for ${DEFAULT_RECALL_LIMIT}.`),
  })
  .refine((input) => input.query === undefined || input.items === undefined, {
    error: 'send either query or items, not both',
  });

export type RecallInput = z.infer<typeof recallInput>;
