import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CANCELS_REMINDER, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { reminderIDInput } from '../inputs/reminder-id-input.ts';
import type { ReminderOptions, ReminderTimers, RemindersScope } from '../types.ts';
import { buildReminderTimer } from './build-reminder-timer.ts';
import { readReminderFields } from './read-reminder-fields.ts';
import { readVisibleReminder } from './read-visible-reminder.ts';

const cancelReminderOutput = z.object({ kind: z.literal('cancelled') });

const cancelRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('not-found') }),
  z.object({ kind: z.literal('delivered') }),
  z.object({ kind: z.literal('already-cancelled') }),
]);

// Stops delivery and keeps the reminder, its text and its history. reminders.forget erases them.
export function buildCancelReminder(
  timers: ReminderTimers,
  seesAll: ReminderOptions['seesAll'],
): Operation<
  RemindersScope,
  z.infer<typeof reminderIDInput>,
  z.infer<typeof cancelReminderOutput>,
  z.infer<typeof cancelRefusal>
> {
  return {
    description:
      'Cancels a reminder that is still to come, so it never comes. Use it when the owner no ' +
      'longer wants it. A reminder that already came or was cancelled stays as it is.',
    toolName: 'reminders_cancel',
    input: reminderIDInput,
    output: cancelReminderOutput,
    refusal: cancelRefusal,
    impact: () => CANCELS_REMINDER,
    describe: async (input, tx) => ({
      sentence: 'Cancel a reminder',
      fields: await readReminderFields(tx, input.reminderID),
    }),
    apply: async (tx, input) => {
      const row = await readVisibleReminder(tx, input.reminderID, seesAll);

      if (row === undefined) {
        return refuse({ kind: 'not-found' } as const);
      }

      if (row.state === 'delivered') {
        return refuse({ kind: 'delivered' } as const);
      }

      if (row.state === 'cancelled') {
        return refuse({ kind: 'already-cancelled' } as const);
      }

      await timers.cancel(
        tx.wired,
        buildReminderTimer({
          reminderID: row.reminder_id,
          occurrenceID: row.occurrence_id,
          dueAtMs: row.due_at_ms,
        }).key,
      );

      await tx.append({
        kind: 'reminders.cancelled',
        subject: { type: REMINDER_SUBJECT_TYPE, id: row.reminder_id },
        payload: { occurrenceID: row.occurrence_id },
      });

      return done({ kind: 'cancelled' } as const);
    },
  };
}
