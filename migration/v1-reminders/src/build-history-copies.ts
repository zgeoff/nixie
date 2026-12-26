import type { Reference } from '@heynixie/events';
import { REMINDER_SUBJECT_TYPE } from '@heynixie/reminders';
import type { ImportedReminder } from './types.ts';

// Each v1 record about a reminder holds a copy of its words, so its history event names the
// reminder as copied, and forgetting the reminder erases the record with it.
export function buildHistoryCopies(
  reminders: readonly ImportedReminder[],
): ReadonlyMap<number, readonly Reference[]> {
  return new Map(
    reminders.flatMap((reminder) =>
      reminder.sourceSequences.map((sequence) => [
        sequence,
        [{ role: 'copies', target: { type: REMINDER_SUBJECT_TYPE, id: reminder.reminderID } }],
      ]),
    ),
  );
}
