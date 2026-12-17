import type { SubjectID } from '@heynixie/kernel';
import invariant from 'tiny-invariant';

// The kernel brands each subject ID it mints; a row read back holds the same ID as plain text.
export function toReminderID(id: string): SubjectID<'reminders.reminder'> {
  invariant(isReminderID(id), 'a reminder ID is never empty');

  return id;
}

function isReminderID(id: string): id is SubjectID<'reminders.reminder'> {
  return id !== '';
}
