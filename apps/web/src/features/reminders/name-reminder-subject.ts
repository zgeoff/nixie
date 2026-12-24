import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';

// A reminder a question or an activity row names, by its name on the page. null once the list holds
// it no more.
export async function nameReminderSubject(
  subject: SubjectRef,
  read: ReadAct,
): Promise<string | null> {
  let page = await read('reminders.list', {});

  let reminder = page.reminders.find((candidate) => candidate.reminderID === subject.id);

  while (reminder === undefined && page.next !== null) {
    page = await read('reminders.list', { after: page.next });

    reminder = page.reminders.find((candidate) => candidate.reminderID === subject.id);
  }

  if (reminder === undefined || reminder.name === null) {
    return null;
  }

  return `the reminder “${reminder.name}”`;
}
