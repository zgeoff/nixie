import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { ENDS_REMINDER, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { reminderIDInput } from '../inputs/reminder-id-input.ts';
import type { ReminderPorts, RemindersScope } from '../types.ts';
import { readReminderFields } from './read-reminder-fields.ts';
import { WAITING_KINDS, readWaitingReminder } from './read-waiting-reminder.ts';
import { buildRefusalSchema } from './reminder-refusal.ts';
import { toReminderID } from './to-reminder-id.ts';

const cancelReminderOutput = z.strictObject({ reminderID: field.id('reminders.reminder') });
const cancelRefusal = buildRefusalSchema(WAITING_KINDS);

// Stops delivery and keeps the reminder, its words and its history. A forget erases them.
export function buildCancelReminder(
  ports: ReminderPorts,
): Operation<
  RemindersScope,
  z.infer<typeof reminderIDInput>,
  z.infer<typeof cancelReminderOutput>,
  z.infer<typeof cancelRefusal>
> {
  return {
    description:
      'Cancels a reminder that is still to come, so it never comes again. Use it when {{ owner.name }} no longer wants it. To drop only the next time of one that repeats, use reminders_skip. A reminder that already came or was cancelled stays as it is.',
    toolName: 'reminders_cancel',
    input: reminderIDInput,
    content: [],
    output: cancelReminderOutput,
    refusal: cancelRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    check: async (input, tx) => {
      const found = await readWaitingReminder(tx, input.reminderID);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({
      ...ENDS_REMINDER,
      uses: [{ type: REMINDER_SUBJECT_TYPE, id: input.reminderID }],
    }),
    describe: async (input, tx) => ({
      sentence: 'Cancel a reminder',
      fields: await readReminderFields(tx, ports, input.reminderID),
    }),
    apply: async (tx, input) => {
      const found = await readWaitingReminder(tx, input.reminderID);

      if (found.kind === 'refused') {
        return found;
      }

      const reminder = { type: REMINDER_SUBJECT_TYPE, id: input.reminderID } as const;

      await ports.timers.cancel(tx.wired, input.reminderID);
      await tx.append({ kind: 'reminders.cancelled', subject: reminder, copies: [], payload: {} });
      await tx.withdrawQuestions(reminder);

      return done({ reminderID: toReminderID(input.reminderID) });
    },
  };
}
