import { field } from '@heynixie/kernel';
import { z } from 'zod';
import {
  MAX_CITED_SOURCES,
  MAX_GIST_LENGTH,
  MAX_TOPIC_LENGTH,
  MAX_TRIGGERS,
  MAX_TRIGGER_LENGTH,
  MEMORY_SUBJECTS,
} from '../constants.ts';
import { countCodePoints } from '../utils/count-code-points.ts';

// How a model works out an end time from what was said, wherever it writes one.
export const UNTIL_CONVENTIONS =
  'An end time resolves in the zone of the message that states the time limit, from the time that message was sent, never from the time the memory is written. If a recalled excerpt lacks the original zone, check the original message before resolving a relative date. Today or tonight ends at the end of that day; tomorrow at the end of the next day; this week or the weekend at the end of that Sunday; a named day, such as until Friday, at the end of the next such day; a plain date at the end of that date. The end of a day is 23:59:59. A vague span, such as for a while or for now, gives no end time.';

export const sourceField = field.subject();

export const topicField = oneLine(
  MAX_TOPIC_LENGTH,
  `set topic to a path such as home/garden, of 1 to ${MAX_TOPIC_LENGTH} characters`,
);

// The fields remember and edit share, each with the words a model reads.
export const contentFields = {
  text: trimmedText('set text to the fact to remember, in a full sentence').describe(
    'The fact, in your own words, up to 2,000 characters, or 6,000 for a self-note.',
  ),
  subject: z
    .enum(MEMORY_SUBJECTS, { error: "set subject to 'owner', 'shared' or 'self'" })
    .describe(
      'Whose the item is: owner for a fact about {{ owner.name }}; shared for something between you two, such as a nickname or a running joke; self for a note in your own voice about yourself, such as your tastes.',
    ),
  sourceIDs: z
    .array(sourceField)
    .min(1, { error: 'set sourceIDs to the short ID of what this item came from' })
    .max(MAX_CITED_SOURCES, {
      error: `set sourceIDs to at most ${MAX_CITED_SOURCES} short IDs of what this item came from`,
    })
    .describe(
      'The IDs of what the fact came from, such as the message {{ owner.name }} typed it in or a note, so {{ owner.name }} can check the memory against its source. Name only IDs you have seen.',
    ),
  until: field.time().nullable(),
  gist: oneLine(
    MAX_GIST_LENGTH,
    `set gist to one line of 1 to ${MAX_GIST_LENGTH} characters`,
  ).describe(
    'One line, up to 80 characters, that tells the item apart in a list, such as "library opening hours".',
  ),
  topic: topicField.describe(
    'A path that groups the item with others, up to 40 characters, such as home/garden. Reuse a topic when one fits, and make a new one when none does.',
  ),
  triggers: z
    .array(
      z
        .string()
        .max(MAX_TRIGGER_LENGTH, {
          error: `set triggers to at most ${MAX_TRIGGERS} phrases of at most ${MAX_TRIGGER_LENGTH} characters`,
        })
        .transform((trigger) => trigger.trim())
        .refine((trigger) => trigger !== '', { error: 'a trigger needs words' }),
    )
    .max(MAX_TRIGGERS, {
      error: `set triggers to at most ${MAX_TRIGGERS} phrases of at most ${MAX_TRIGGER_LENGTH} characters`,
    })
    .describe(
      'Up to 5 phrases that bring the item to mind when a message mentions them, such as ["dentist"]. Pass only phrases specific to the item, because a broad one such as "home" fits far too many turns.',
    ),
};

function trimmedText(error: string) {
  return z
    .string()
    .transform((text) => text.trim())
    .refine((text) => text !== '', { error });
}

function oneLine(limit: number, error: string) {
  return z
    .string()
    .transform((text) => text.trim())
    .refine((text) => text !== '' && countCodePoints(text) <= limit && !/[\n\r]/u.test(text), {
      error,
    });
}

export const itemIDField = field
  .id('memory.item')
  .describe("The item's ID, as memory_recall shows it, such as mem_7k2q.");

export const versionField = z
  .int({ error: 'set version to the version that memory_recall showed' })
  .min(1, { error: 'set version to the version that memory_recall showed' })
  .describe(
    'The version memory_recall shows for the item, such as 2. The call is refused when the item has changed since.',
  );
