import { boundedText, trueOnly, uniqueItems } from '@heynixie/tools/definition';
import { z } from 'zod';

// Long enough for a UUID.
export const itemIDMaxLength = 64;

const subjectsSchema = uniqueItems(
  z
    .array(z.enum(['owner', 'self', 'shared']))
    .min(1)
    .max(3),
)
  .exactOptional()
  .describe(
    'Return only these subjects: owner for facts about {{ owner.name }}, shared for ' +
      'what you and {{ owner.name }} share, self for your self-notes. Leave it out for all 3.',
  );

export const recallInputSchema = z.strictObject({
  query: z
    .string()
    .exactOptional()
    .describe(
      'Words to search for, such as "sister\'s birthday". Pass only one of query, ' +
        'itemIDs, topic and topics. Leave all 4 out to list every active item a page at a time.',
    ),
  itemIDs: z
    .array(boundedText({ maxLength: itemIDMaxLength }))
    .max(100)
    .exactOptional()
    .describe(
      'The IDs of the items to read, as recall shows them, such as k3v9q2m7xa. When a ' +
        'search or a read by ID leaves items out, pass the IDs in its leftOut here to read them.',
    ),
  includeRetired: z
    .boolean()
    .exactOptional()
    .describe('Also return retired items. Leave it out for active items only.'),
  includeHistory: z
    .boolean()
    .exactOptional()
    .describe(
      'Also return every earlier version of each item. Leave it out for the current version only.',
    ),
  after: z
    .string()
    .regex(/^[0-9]+$/u)
    .exactOptional()
    .describe(
      "The page before's next value, such as 40, to continue a list, a topic or topics. " +
        "Don't pass it with query or itemIDs.",
    ),
  limit: z
    .int()
    .min(1)
    .max(100)
    .exactOptional()
    .describe('The most items a page returns, from 1 to 100. Leave it out for 20.'),
  topic: boundedText({ minLength: 1, maxLength: 40 })
    .exactOptional()
    .describe(
      'A topic, such as home or people/friends, to list the gist of every active, ' +
        "unpinned item under it, sub-topics included. Case doesn't matter. Don't pass " +
        'includeRetired, includeHistory or limit with it.',
    ),
  topics: trueOnly()
    .exactOptional()
    .describe(
      'Set it to true to list every topic with its subject and item count. Pass no ' +
        'includeRetired, includeHistory or limit with it.',
    ),
  subjects: subjectsSchema,
});
