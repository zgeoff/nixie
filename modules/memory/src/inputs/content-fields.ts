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
    'The fact, in your own words. At most 6,000 characters for a self-note and 2,000 for anything else.',
  ),
  subject: z
    .enum(MEMORY_SUBJECTS, { error: "set subject to 'owner', 'shared' or 'self'" })
    .describe(
      'Whose the item is: owner for a fact about {{ owner.name }}; shared for something between you two, such as a running joke; self for a note in your own voice about yourself.',
    ),
  from: z
    .array(sourceField)
    .max(MAX_CITED_SOURCES, {
      error: `set from to at most ${MAX_CITED_SOURCES} short IDs of what this item came from`,
    })
    .describe(
      'The short IDs of what the fact came from, such as a message or a notebook note, so {{ owner.name }} can check the memory against where it came from. Name only IDs you have seen in the conversation or a tool result.',
    ),
  until: field
    .time()
    .nullable()
    .describe(
      'When the fact stops being true. After it, the item leaves search and turns. null gives the item no end. Leave it out for a new item with no end, or to keep the end an item has.',
    ),
  gist: z
    .string()
    .max(MAX_GIST_LENGTH, {
      error: `set gist to one line of at most ${MAX_GIST_LENGTH} characters`,
    })
    .transform((gist) => gist.trim())
    .describe('One line that says what the item is about, such as "library opening hours".'),
  topic: z
    .string()
    .max(MAX_TOPIC_LENGTH, {
      error: `set topic to a path such as home/garden, of at most ${MAX_TOPIC_LENGTH} characters`,
    })
    .transform((topic) => topic.trim().toLowerCase())
    .describe('A topic path that groups the item with others, such as home/garden.'),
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
    .describe('Phrases that bring the item into a turn that mentions them, such as ["dentist"].'),
};

export const itemField = field
  .id('memory.item')
  .describe('The item ID or the short ID that memory_recall shows, such as mem_7k2q.');

export const versionField = z
  .int({ error: 'set version to the version that recall showed' })
  .min(1, { error: 'set version to the version that recall showed' })
  .describe('The version that memory_recall shows for the item, such as 2.');

function trimmedText(error: string) {
  return z
    .string()
    .transform((text) => text.trim())
    .refine((text) => text !== '', { error });
}
