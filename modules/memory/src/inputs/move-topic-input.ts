import { z } from 'zod';
import { MAX_MOVED_ITEMS, MEMORY_SUBJECTS } from '../constants.ts';
import { itemIDField, topicField, versionField } from './content-fields.ts';

const subject = z
  .enum(MEMORY_SUBJECTS, { error: "set subject to 'owner', 'shared' or 'self'" })
  .describe('Whose the topic is: owner, shared or self. A topic belongs to one subject.');

const target = z
  .strictObject({
    topic: topicField.describe('The topic the items get, such as town/library.'),
    subject,
  })
  .describe('Where the items go.');

const sourceTopic = z
  .string()
  .transform((topic) => topic.trim())
  .refine((topic) => topic !== '', { error: 'set topic to the topic to move' })
  .describe('The topic to move, with every sub-topic under it, such as places.');

const source = z
  .strictObject({ topic: sourceTopic, subject })
  .describe('A whole topic to move, retired items too. Leave out items with it.');

const movedItems = z
  .array(itemIDField)
  .min(1)
  .max(MAX_MOVED_ITEMS, { error: `set items to at most ${MAX_MOVED_ITEMS} IDs` })
  .describe('Single items to move, by their IDs. Leave out from with it.');

const expected = z
  .array(
    z.strictObject({
      itemID: itemIDField,
      version: versionField,
      state: z.enum(['active', 'retired']).describe('The state you read for this item.'),
    }),
  )
  .max(MAX_MOVED_ITEMS)
  .describe(
    'The version and state you read for each ID in items, in the same order. If any changed, nothing moves. Leave this out to move the latest versions or when you give from.',
  );

// One of from and items, which the operation can say only in words: a model's tool takes one object.
export const moveTopicInput = z
  .strictObject({
    from: source.exactOptional(),
    items: movedItems.exactOptional(),
    expected: expected.exactOptional(),
    to: target,
  })
  .refine((input) => (input.from === undefined) !== (input.items === undefined), {
    error: 'give exactly one of from and items',
    abort: true,
  })
  .refine(
    (input) => {
      const items = input.items;

      return (
        input.expected === undefined ||
        (items !== undefined &&
          items.length === input.expected.length &&
          input.expected.every((item, index) => item.itemID === items[index]))
      );
    },
    {
      error: 'give the version and state of each item in the same order as items',
    },
  );

export type MoveTopicInput = z.infer<typeof moveTopicInput>;
