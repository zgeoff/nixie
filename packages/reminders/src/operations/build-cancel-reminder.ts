import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { match } from 'ts-pattern';
import { REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { parseReminderIDInput } from '../inputs/parse-reminder-id-input.ts';
import type { CancelReminderOutput, ReminderIDInput, Timers } from '../types.ts';
import { buildReminderTimer } from './build-reminder-timer.ts';
import { readVisibleReminder } from './read-visible-reminder.ts';

// Stops delivery and keeps the reminder, its text and its history. reminders.forget erases them.
export function buildCancelReminder(
  timers: Timers,
): Operation<ReminderIDInput, CancelReminderOutput> {
  return operation<ReminderIDInput, CancelReminderOutput>({
    parse: parseReminderIDInput,
    run(tx, input) {
      const row = readVisibleReminder(tx, input.reminderID);

      if (row === undefined) {
        return { kind: 'not-found' };
      }

      return match(row.state)
        .returnType<CancelReminderOutput>()
        .with('delivered', () => ({ kind: 'delivered' }))
        .with('cancelled', () => ({ kind: 'already-cancelled' }))
        .with('scheduled', 'waiting', 'failing', () => {
          timers.cancel(
            tx,
            buildReminderTimer({
              reminderID: row.reminder_id,
              occurrenceID: row.occurrence_id,
              dueAtMs: row.due_at_ms,
            }).key,
          );

          tx.append({
            kind: 'reminders.cancelled',
            subject: { type: REMINDER_SUBJECT_TYPE, id: row.reminder_id },
            payload: { occurrenceID: row.occurrence_id },
          });

          return { kind: 'cancelled' };
        })
        .exhaustive();
    },
  });
}
