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

export const sourceField = field.subject();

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
    .max(MAX_CITED_SOURCES, {
      error: `set sourceIDs to at most ${MAX_CITED_SOURCES} short IDs of what this item came from`,
    })
    .describe(
      'The IDs of what the fact came from, such as the message {{ owner.name }} typed it in or a note, so {{ owner.name }} can check the memory against its source. Name only IDs you have seen.',
    ),
  until: field.time().nullable(),
  gist: z
    .string()
    .max(MAX_GIST_LENGTH, {
      error: `set gist to one line of at most ${MAX_GIST_LENGTH} characters`,
    })
    .transform((gist) => gist.trim())
    .describe(
      'One line, up to 200 characters, that tells the item apart in a list, such as "library opening hours".',
    ),
  topic: z
    .string()
    .max(MAX_TOPIC_LENGTH, {
      error: `set topic to a path such as home/garden, of at most ${MAX_TOPIC_LENGTH} characters`,
    })
    .transform((topic) => topic.trim().toLowerCase())
    .describe(
      'A path that groups the item with others, up to 100 characters, such as home/garden. Reuse a topic when one fits, and make a new one when none does.',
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
      'Up to 10 phrases that bring the item to mind when a message mentions them, such as ["dentist"]. Pass only phrases specific to the item, because a broad one such as "home" fits far too many turns.',
    ),
};

export const itemIDField = field
  .id('memory.item')
  .describe("The item's ID, as memory_recall shows it, such as mem_7k2q.");

export const versionField = z
  .int({ error: 'set version to the version that memory_recall showed' })
  .min(1, { error: 'set version to the version that memory_recall showed' })
  .describe(
    'The version memory_recall shows for the item, such as 2. The call is refused when the item has changed since.',
  );

function trimmedText(error: string) {
  return z
    .string()
    .transform((text) => text.trim())
    .refine((text) => text !== '', { error });
}
