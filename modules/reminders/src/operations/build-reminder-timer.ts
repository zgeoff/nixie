import { REMINDER_SUBJECT_TYPE, REMINDER_TIMER_TOPIC } from '../constants.ts';
import type { ReminderOccurrence, TimerDraft } from '../types.ts';

// The occurrence ID never changes, so a crash, a replay or a reschedule repeats the same key, and a
// receiver that dedupes on it accepts the occurrence once. The payload carries IDs only.
export function buildReminderTimer(occurrence: ReminderOccurrence): TimerDraft {
  return {
    key: `reminders/${occurrence.occurrenceID}`,
    topic: REMINDER_TIMER_TOPIC,
    dueAtMs: occurrence.dueAtMs,
    payload: { reminderID: occurrence.reminderID, occurrenceID: occurrence.occurrenceID },
    copies: { type: REMINDER_SUBJECT_TYPE, id: occurrence.reminderID },
  };
}
