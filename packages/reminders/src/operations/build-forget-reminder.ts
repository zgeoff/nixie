import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { REMINDER_SUBJECT_TYPE, TIMER_SUBJECT_TYPE } from '../constants.ts';
import { parseReminderIDInput } from '../inputs/parse-reminder-id-input.ts';
import type { ForgetReminderOutput, ReminderIDInput, Timers } from '../types.ts';
import { buildReminderTimer } from './build-reminder-timer.ts';
import { readVisibleReminder } from './read-visible-reminder.ts';

// One transaction erases the timer, every event about the reminder, the message it delivered and
// the imported v1 records it came from. Imported v1 conversation turns that mention it stay: no
// operation erases imported conversation history in this release.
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

      const sources = tx
        .all('SELECT source_event_id FROM reminders_sources WHERE reminder_id = ?', row.reminder_id)
        .map((source) => source['source_event_id'])
        .filter((eventID) => typeof eventID === 'string');

      tx.erase({ subject: { type: TIMER_SUBJECT_TYPE, id: timer.key } });
      tx.erase({ subject: { type: REMINDER_SUBJECT_TYPE, id: row.reminder_id } });

      for (const eventID of sources) {
        tx.erase({ eventID });
      }

      return { kind: 'forgotten' };
    },
  });
}
