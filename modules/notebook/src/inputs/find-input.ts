import { whoseInput } from '@heynixie/versions';
import { z } from 'zod';
import { MAX_QUERY_CHARS } from '../constants.ts';
import { noteFields } from './note-fields.ts';

export const findInput = z.strictObject({
  query: z
    .string()
    .trim()
    .min(1)
    .max(MAX_QUERY_CHARS)
    .describe(
      'What to look for, in words or in your own description, such as "flat deposit". A note matches on any of the words.',
    ),
  by: z
    .enum(['words', 'meaning', 'both'])
    .optional()
    .describe(
      'How the query matches: words, the words a note holds; meaning, what it is about; or both. Leave it out for both.',
    ),
  tags: noteFields.tags
    .optional()
    .describe(
      'Tags a note must all hold, in any case, such as ["research"]. Leave it out for notes with any tags.',
    ),
  include: noteFields.include,
  whose: whoseInput.optional(),
  after: z
    .int()
    .min(1)
    .optional()
    .describe(
      "The page before's next value, to read the page after it, with the same other fields. Leave it out for the first page.",
    ),
});

export type FindInput = z.infer<typeof findInput>;
