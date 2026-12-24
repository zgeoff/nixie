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
  .describe('A whole topic to move, retired items too.');

const movedItems = z
  .array(itemIDField)
  .min(1)
  .max(MAX_MOVED_ITEMS, { error: `set items to at most ${MAX_MOVED_ITEMS} IDs` })
  .describe('Single items to move, by their IDs.');

export const moveTopicInput = z.union([
  z.strictObject({ from: source, to: target }),
  z.strictObject({ items: movedItems, to: target }),
]);

export type MoveTopicInput = z.infer<typeof moveTopicInput>;
