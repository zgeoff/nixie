import { boundedText } from '@heynixie/tools/definition';
import { z } from 'zod';

// The JSON schema of the label fields that memory.remember and memory.edit share. The pattern keeps
// each label to one line.
const oneLine = String.raw`^[^\n\r  ]+$`;

const gist = boundedText({ minLength: 1, maxLength: 80 })
  .regex(new RegExp(oneLine, 'u'))
  .describe(
    'A one-line summary that tells the item apart in a list, up to 80 characters, ' +
      'such as "Takes the window seat on long flights".',
  );

const topic = boundedText({ minLength: 1, maxLength: 40 })
  .regex(new RegExp(oneLine, 'u'))
  .describe('A topic of the memory index, such as home or work/standups, up to 40 characters.');

// the topic of an item that a write files, which may start a new topic
const itemTopic = topic.describe(
  'The one topic the item belongs to, such as home or work/standups, up to 40 characters. ' +
    'Reuse a topic when one fits, and make a new one when none does.',
);

const triggers = z
  .array(boundedText({ minLength: 1, maxLength: 60 }).regex(new RegExp(oneLine, 'u')))
  .max(5)
  .describe(
    'Up to 5 short phrases that bring the item up when {{ owner.name }} says them, ' +
      'such as "flight booking". Pass only phrases specific to the item, because a ' +
      'broad one such as "home" matches almost every turn.',
  );

export const labelInputSchema = { gist, topic, itemTopic, triggers };
