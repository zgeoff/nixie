import { z } from 'zod';
import { noteFields } from './note-fields.ts';

export const forgetInput = z.strictObject({
  noteID: noteFields.noteID,
  version: z
    .int()
    .min(1)
    .optional()
    .describe(
      'The version you read with notebook_read, such as 3. When the note has changed since, nothing is forgotten. Leave it out to forget the note whatever it says now.',
    ),
});

export type ForgetInput = z.infer<typeof forgetInput>;
