import { z } from 'zod';
import { noteFields } from './note-fields.ts';

export const readInput = z.strictObject({
  noteID: noteFields.noteID,
  version: z
    .int()
    .min(1)
    .optional()
    .describe('An older version to read, such as 2. Leave it out for the current one.'),
  part: z
    .union([z.int().min(1), z.literal('all')])
    .optional()
    .describe(
      'The part to read, from 1, or all for the whole text, which a script can hold. Leave it out for part 1. Pass part or find, not both.',
    ),
  find: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Text to look for, in any case, such as "deposit". The result holds the part of its first match, with up to 10 matches. Pass part or find, not both.',
    ),
  includeChecked: z
    .boolean()
    .optional()
    .describe('true shows the checked items of a checklist too. Leave it out for the open ones.'),
  showPrivate: noteFields.showPrivate,
});

export type ReadInput = z.infer<typeof readInput>;
