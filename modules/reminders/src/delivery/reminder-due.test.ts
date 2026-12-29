import { expect, test } from 'bun:test';
import { reminderDue } from './reminder-due.ts';

test('it tells the assistant the note, the name, the time it was set for and what it can do', () => {
  const words = reminderDue.formatWords?.({
    name: 'Dentist',
    note: 'Call the dentist about the crown.',
    setFor: 'Tue 9 Mar, 14:00, Sydney',
    late: null,
  });

  expect(words).toBe(
    [
      'Reminder: Call the dentist about the crown.',
      'Name: Dentist',
      'It was set for Tue 9 Mar, 14:00, Sydney.',
      'nixie itself sends its name to each phone that has notices on, and holds it through quiet hours, so send no notice for it. You can handle this now, hand it to a task, set another for later, or snooze or skip it.',
    ].join('\n'),
  );
});

test('it shows the user the same with how late it came, and leaves out what the assistant can do', () => {
  const words = reminderDue.formatUserWords?.({
    name: 'Dentist',
    note: 'Call the dentist about the crown.',
    setFor: 'Tue 9 Mar, 14:00, Sydney',
    late: '2 h 5 min',
  });

  expect(words).toBe(
    [
      'Reminder: Call the dentist about the crown.',
      'Name: Dentist',
      'It was set for Tue 9 Mar, 14:00, Sydney, and came 2 h 5 min late.',
    ].join('\n'),
  );
});

test('it says that the words of a reminder cannot be read', () => {
  const words = reminderDue.formatUserWords?.({
    name: null,
    note: null,
    setFor: 'Tue 9 Mar, 14:00, Sydney',
    late: null,
  });

  expect(words).toBe(
    "Reminder: its words can't be read.\nIt was set for Tue 9 Mar, 14:00, Sydney.",
  );
});
