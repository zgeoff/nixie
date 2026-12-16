import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { REMINDER_SUBJECT_TYPE, TIMER_SUBJECT_TYPE } from '../constants.ts';
import { parseReminderIDInput } from '../inputs/parse-reminder-id-input.ts';
import type { ForgetReminderOutput, ReminderIDInput, Timers } from '../types.ts';
import { buildReminderTimer } from './build-reminder-timer.ts';
import { readVisibleReminder } from './read-visible-reminder.ts';

// One transaction: cancel any pending timer, then erase the timer's events and every event about the
// reminder. Timer events carry the retry reasons, which can quote a receiver's error. Erasure follows
// copies references, so a message a receiver copied the text into goes too.
export function buildForgetReminder(
  timers: Timers,
): Operation<ReminderIDInput, ForgetReminderOutput> {
  return operation<ReminderIDInput, ForgetReminderOutput>({
    parse: parseReminderIDInput,
    run(tx, input) {
      const row = readVisibleReminder(tx, input.reminderID);

      if (row === undefined) {
        return { kind: 'not-found' };
      }

      const timer = buildReminderTimer({
        reminderID: row.reminder_id,
        occurrenceID: row.occurrence_id,
        dueAtMs: row.due_at_ms,
      });

      if (row.state === 'scheduled' || row.state === 'waiting' || row.state === 'failing') {
        timers.cancel(tx, timer.key);
      }

      tx.erase({ subject: { type: TIMER_SUBJECT_TYPE, id: timer.key } });
      tx.erase({ subject: { type: REMINDER_SUBJECT_TYPE, id: row.reminder_id } });

      return { kind: 'forgotten' };
    },
  });
}
