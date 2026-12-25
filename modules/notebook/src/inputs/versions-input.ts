import { z } from 'zod';
import { noteFields } from './note-fields.ts';

export const versionsInput = z.strictObject({
  noteID: noteFields.noteID,
  after: z
    .int()
    .min(1)
    .optional()
    .describe(
      "The page before's next value, such as 51, to list the versions older than it. Leave it out for the newest page.",
    ),
  showPrivate: noteFields.showPrivate,
});

export type VersionsInput = z.infer<typeof versionsInput>;
