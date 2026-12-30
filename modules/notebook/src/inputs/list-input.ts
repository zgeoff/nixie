import { whoseInput } from '@heynixie/versions';
import { z } from 'zod';
import { noteFields } from './note-fields.ts';

export const listInput = z.strictObject({
  tags: noteFields.tags
    .optional()
    .describe(
      'Tags a note must all hold, in any case, such as ["research"]. Leave it out for notes with any tags.',
    ),
  order: z
    .enum(['newest', 'oldest'])
    .optional()
    .describe('The order, by last edit. oldest finds old notes to tidy. Leave it out for newest.'),
  include: noteFields.include,
  whose: whoseInput.optional(),
  after: z
    .string()
    .regex(/^\d{1,16}\/\S{1,64}$/u)
    .optional()
    .describe(
      "The page before's next value, to read the page after it, with the same other fields. Leave it out for the first page.",
    ),
  isPrivate: z
    .boolean()
    .optional()
    .describe('Pass true for your own notes, false for the other notes, or leave it out for both.'),
});

export type ListInput = z.infer<typeof listInput>;
