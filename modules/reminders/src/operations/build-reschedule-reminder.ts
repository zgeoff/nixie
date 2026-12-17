import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { match } from 'ts-pattern';
import { REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { parseRescheduleReminderInput } from '../inputs/parse-reschedule-reminder-input.ts';
import type { RescheduleReminderInput, RescheduleReminderOutput, Timers } from '../types.ts';
import { buildReminderTimer } from './build-reminder-timer.ts';
import { isInThePast } from './is-in-the-past.ts';
import { readVisibleReminder } from './read-visible-reminder.ts';

// Keeps the occurrence ID: the occurrence was never accepted, so its delivery key is still unused.
// A waiting or failing reminder goes back to scheduled, which is how the owner recovers one.
export function buildRescheduleReminder(
  timers: Timers,
): Operation<RescheduleReminderInput, RescheduleReminderOutput> {
  return operation<RescheduleReminderInput, RescheduleReminderOutput>({
    parse: parseRescheduleReminderInput,
    run(tx, input) {
      const row = readVisibleReminder(tx, input.reminderID);

      if (row === undefined) {
        return { kind: 'not-found' };
      }

      return match(row.state)
        .returnType<RescheduleReminderOutput>()
        .with('delivered', () => ({ kind: 'delivered' }))
        .with('cancelled', () => ({ kind: 'cancelled' }))
        .with('scheduled', 'waiting', 'failing', () => {
          if (isInThePast(input.dueAtMs, tx.nowMs)) {
            return { kind: 'in-the-past', nowMs: tx.nowMs };
          }

          tx.append({
            kind: 'reminders.rescheduled',
            subject: { type: REMINDER_SUBJECT_TYPE, id: row.reminder_id },
            payload: { occurrenceID: row.occurrence_id, dueAtMs: input.dueAtMs },
          });

          timers.at(
            tx,
            buildReminderTimer({
              reminderID: row.reminder_id,
              occurrenceID: row.occurrence_id,
              dueAtMs: input.dueAtMs,
            }),
          );

          return {
            kind: 'rescheduled',
            reminderID: row.reminder_id,
            occurrenceID: row.occurrence_id,
            dueAtMs: input.dueAtMs,
          };
        })
        .exhaustive();
    },
  });
}
