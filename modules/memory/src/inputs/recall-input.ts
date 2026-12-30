import { field } from '@heynixie/kernel';
import { whoseInput } from '@heynixie/versions';
import { z } from 'zod';
import {
  DEFAULT_RECALL_LIMIT,
  MAX_NAMED_ITEMS,
  MAX_QUERY_LENGTH,
  MAX_RECALL_LIMIT,
  MEMORY_SUBJECTS,
} from '../constants.ts';

export const afterField = z
  .string()
  .regex(/^\d{1,15}$/u, { error: 'set after to the after value of the page before' })
  .optional()
  .describe('The after value of the page before, for the next page. Leave it out for the first.');

// With none of query, itemIDs, topic and topics, recall lists the newest items.
export const recallInput = z
  .strictObject({
    query: z
      .string()
      .max(MAX_QUERY_LENGTH, {
        error: `set query to text of at most ${MAX_QUERY_LENGTH} characters`,
      })
      .optional()
      .describe(
        'What to look for, such as "when the library closes". It matches by words and by meaning, among items in use. Pass at most one of query, itemIDs, topic and topics. Leave all of them out to list the newest items.',
      ),
    itemIDs: z
      .array(field.id('memory.item'))
      .min(1)
      .max(MAX_NAMED_ITEMS, {
        error: `set itemIDs to a list of at most ${MAX_NAMED_ITEMS} IDs`,
      })
      .optional()
      .describe(
        "The items to read, in the order you want them, retired ones too. missing lists any that can't be read.",
      ),
    topic: z
      .string()
      .min(1)
      .optional()
      .describe(
        'A topic to open, such as people/friends. It lists the ID and gist of every item in use under it and its sub-topics.',
      ),
    topics: z.literal(true).optional().describe('true lists every topic with its count of items.'),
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
        'true adds every earlier version of each item, with its labels and the version that replaced it, and each time the item was retired, restored or ended by its end time. Leave it out for the current version only.',
      ),
    limit: z
      .int()
      .min(1)
      .max(MAX_RECALL_LIMIT, { error: `set limit to a whole number from 1 to ${MAX_RECALL_LIMIT}` })
      .optional()
      .describe(
        `The most items to return, up to ${MAX_RECALL_LIMIT}. Leave it out for ${DEFAULT_RECALL_LIMIT}, or for every item that itemIDs names. leftOut names any items the answer had no room for, which you can recall by their IDs.`,
      ),
    whose: whoseInput.optional(),
    after: afterField,
  })
  .refine(
    (input) =>
      [input.query, input.itemIDs, input.topic, input.topics].filter((way) => way !== undefined)
        .length <= 1,
    { error: 'send at most one of query, itemIDs, topic and topics' },
  )
  .refine(
    (input) =>
      (input.topic === undefined && input.topics === undefined) ||
      (input.includeRetired === undefined &&
        input.includeHistory === undefined &&
        input.limit === undefined),
    { error: 'topic and topics take none of includeRetired, includeHistory and limit' },
  )
  .refine(
    (input) =>
      input.after === undefined || (input.query === undefined && input.itemIDs === undefined),
    { error: 'after continues a list, a topic or topics, so send it without query and itemIDs' },
  );

export type RecallInput = z.infer<typeof recallInput>;
