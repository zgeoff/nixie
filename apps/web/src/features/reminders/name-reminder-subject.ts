import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';

// A reminder a question or an activity row names, by its name on the page. null once the list holds
// it no more.
export async function nameReminderSubject(
  subject: SubjectRef,
  read: ReadAct,
): Promise<string | null> {
  const listed = await read('reminders.list', {});

  const reminder = listed.reminders.find((candidate) => candidate.reminderID === subject.id);

  if (reminder === undefined || reminder.name === null) {
    return null;
  }

  return `the reminder “${reminder.name}”`;
}
