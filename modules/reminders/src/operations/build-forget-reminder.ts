import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { ERASES_REMINDER, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { reminderIDInput } from '../inputs/reminder-id-input.ts';
import type { ReminderOptions, RemindersScope } from '../types.ts';
import { readReminderFields } from './read-reminder-fields.ts';
import { readVisibleReminder } from './read-visible-reminder.ts';

const forgetReminderOutput = z.object({
  kind: z.literal('forgotten'),

  // a damaged record hid what it links to, so something that quotes the reminder may stay
  mayLeaveQuotes: z.literal(true).exactOptional(),
});

const notFound = z.object({ kind: z.literal('not-found') });

// Erases every event about the reminder, with each copy that names it, such as the message it
// delivered and its timer's events, so a pending timer goes with it.
export function buildForgetReminder(
  seesAll: ReminderOptions['seesAll'],
): Operation<
  RemindersScope,
  z.infer<typeof reminderIDInput>,
  z.infer<typeof forgetReminderOutput>,
  z.infer<typeof notFound>
> {
  return {
    description:
      'Forgets a reminder: erases its text, its history and the message it delivered. Nothing ' +
      'can bring it back.',
    input: reminderIDInput,
    output: forgetReminderOutput,
    refusal: notFound,
    impact: () => ERASES_REMINDER,
    describe: async (input, tx) => ({
      sentence: 'Forget a reminder',
      fields: await readReminderFields(tx, input.reminderID),
    }),
    apply: async (tx, input) => {
      const row = await readVisibleReminder(tx, input.reminderID, seesAll);

      if (row === undefined) {
        return refuse({ kind: 'not-found' } as const);
      }

      const erased = await tx.forget({ type: REMINDER_SUBJECT_TYPE, id: row.reminder_id });

      return done({
        kind: 'forgotten',
        ...(erased.mayLeaveQuotes === true ? { mayLeaveQuotes: true } : {}),
      } as const);
    },
  };
}
