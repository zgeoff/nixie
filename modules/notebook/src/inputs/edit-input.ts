import { z } from 'zod';
import { noteFields } from './note-fields.ts';

export const editInput = z.strictObject({
  noteID: noteFields.noteID,
  version: z
    .int()
    .min(1)
    .optional()
    .describe(
      'The version you read with notebook_read, such as 3. Leave it out only when append is the one change.',
    ),
  body: z
    .string()
    .min(1)
    .optional()
    .describe('A whole new text, in Markdown. Pass it on its own, without changes or append.'),
  changes: noteFields.changes.optional(),
  append: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Text to add at the end, after any changes. It joins the text with no break, so start it with a new line when you want one.',
    ),
  title: noteFields.title.optional(),
  tags: noteFields.tags
    .optional()
    .describe('Tags that replace all the tags, up to 10, or [] to clear them.'),
  isPrivate: z
    .boolean()
    .optional()
    .describe(
      "true asks {{ owner.name }} not to read the note in nixie's app, and false lifts it. It changes nothing for you. Leave it out to keep it as it is.",
    ),
  retireAt: noteFields.retireAt
    .nullable()
    .optional()
    .describe(
      'When to retire the note by itself, as a time, such as 2027-04-03T18:00:00+01:00, or null to clear the date. Leave it out to keep the date. Pass retireAt or retireOn, not both.',
    ),
  retireOn: noteFields.retireOn.optional(),
});

export type EditInput = z.infer<typeof editInput>;
