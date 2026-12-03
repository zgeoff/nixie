import { toolTriggerSchema } from '@heynixie/contract';
import { z } from 'zod';

const reminderIDSchema = z
  .string()
  .min(1)
  .describe(
    'The ID of the reminder, as reminder.list or reminder.set shows it, such as r5k2m8p3qa.',
  );

const nameSchema = z.string().min(1).describe('A short name for the reminder, such as "Bins".');

const noteSchema = z
  .string()
  .min(1)
  .describe('What the reminder says when it fires, such as "Put the bins out".');

export const reminderSetInputSchema = z.strictObject({
  name: nameSchema,
  note: noteSchema,
  trigger: toolTriggerSchema,
});

export const reminderUpdateInputSchema = z.strictObject({
  reminder: reminderIDSchema,
  name: nameSchema.optional().describe('A new name. Leave it out to keep the name.'),
  note: noteSchema.optional().describe('A new note. Leave it out to keep the note.'),
  trigger: toolTriggerSchema
    .optional()
    .describe(
      'A new trigger, which counts from now: a repeating schedule, or one time. Leave it out to ' +
        'keep the trigger.',
    ),
});

export const reminderSnoozeInputSchema = z.strictObject({
  reminder: reminderIDSchema,
  until: z.iso
    .datetime({ offset: true, local: true })
    .describe(
      'When the next fire should come instead, in ISO 8601, after that fire and before the one ' +
        'after it, such as 2026-12-03T18:30:00. A time with no offset is read in the zone of ' +
        'the person nixie works for.',
    ),
});

export const reminderSkipInputSchema = z.strictObject({ reminder: reminderIDSchema });
export const reminderCancelInputSchema = z.strictObject({ reminder: reminderIDSchema });
