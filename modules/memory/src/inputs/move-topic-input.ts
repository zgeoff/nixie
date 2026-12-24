import { z } from 'zod';
import { MAX_MOVED_ITEMS, MEMORY_SUBJECTS } from '../constants.ts';
import { itemIDField, topicField } from './content-fields.ts';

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

// One of from and items, which the operation can say only in words: a model's tool takes one object.
export const moveTopicInput = z
  .strictObject({
    from: source.exactOptional(),
    items: movedItems.exactOptional(),
    to: target,
  })
  .refine((input) => (input.from === undefined) !== (input.items === undefined), {
    error: 'give exactly one of from and items',
    abort: true,
  });

export type MoveTopicInput = z.infer<typeof moveTopicInput>;
