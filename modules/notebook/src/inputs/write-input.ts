import { z } from 'zod';
import { checklistEntry } from './checklist-change.ts';
import { noteFields } from './note-fields.ts';

export const writeInput = z.strictObject({
  title: noteFields.title,
  body: z
    .string()
    .min(1)
    .optional()
    .describe(
      'The text of the note, in Markdown, up to 50,000 characters unless a refusal names another limit. Pass body or checklist. Split a longer text into notes linked part-of.',
    ),
  checklist: z
    .array(checklistEntry)
    .optional()
    .describe(
      'The first items of a checklist, in order and numbered from 1, or [] for an empty one. Pass body or checklist.',
    ),
  tags: noteFields.tags.optional(),
  isPrivate: z
    .boolean()
    .optional()
    .describe(
      "true asks {{ owner.name }} not to read the note in nixie's app. It changes nothing for you. Leave it out for false.",
    ),
  retireAt: noteFields.retireAt.optional(),
  retireOn: noteFields.retireOn.optional(),
});

export type WriteInput = z.infer<typeof writeInput>;
