import { field } from '@heynixie/kernel';
import { scheduleSchema } from '@heynixie/timers';
import { z } from 'zod';
import { buildWordsField } from './build-words-field.ts';

const nameField = buildWordsField('set name to a short name for the reminder');
const noteField = buildWordsField('set note to the words the reminder should say');

const whenField = z.union([
  z.strictObject({
    at: field.time().describe('When it comes, once. It must be later than now.'),
  }),
  z.strictObject({ schedule: scheduleSchema }),
]);

export const CONTENT_FIELDS = {
  name: nameField.describe('A short name for the reminder, such as "Bins".'),
  note: noteField.describe('What the reminder says when it comes, such as "Put the bins out".'),
  when: whenField.describe('When it comes: at one time, or on a schedule for a repeat.'),
} as const;

export const EDITED_FIELDS = {
  name: nameField.describe('A new name. Leave it out to keep the name.').exactOptional(),
  note: noteField.describe('A new note. Leave it out to keep the note.').exactOptional(),
  when: whenField
    .describe('A new time or schedule, which counts from now. Leave it out to keep the time.')
    .exactOptional(),
} as const;
