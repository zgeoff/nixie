import { MAX_TEXT_CHANGES } from '@heynixie/text-edit';
import { z } from 'zod';
import { checklistChange } from './checklist-change.ts';
import { noteFields } from './note-fields.ts';

export const editChecklistInput = z.strictObject({
  noteID: noteFields.noteID,
  version: z.int().min(1).describe('The version you read with notebook_read, such as 2.'),
  changes: z
    .array(checklistChange)
    .min(1)
    .max(MAX_TEXT_CHANGES)
    .describe(
      'Up to 50 changes, in order, such as [{"add":"Book a table","section":"Dinner"},{"check":3},{"edit":4,"detail":null},{"move":5,"section":null}]. A null detail clears it, and a null section takes the item out of its section.',
    ),
});

export type EditChecklistInput = z.infer<typeof editChecklistInput>;
