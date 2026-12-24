import { expect, test } from 'bun:test';
import { rescheduleReminderInput } from './reschedule-reminder-input.ts';

test('it accepts a reminder ID and a due time', () => {
  expect(
    rescheduleReminderInput.safeParse({ reminderID: 'r-1', dueAtMs: 5 }),
  ).toStrictEqual<unknown>({
    success: true,
    data: { reminderID: 'r-1', dueAtMs: 5 },
  });
});

test.each([
  ['a missing reminder ID', { dueAtMs: 5 }, ['reminderID']],
  ['a missing due time', { reminderID: 'r-1' }, ['dueAtMs']],
])('it refuses %s at the field it names', (_name, input, path) => {
  expect(rescheduleReminderInput.safeParse(input).error?.issues).toMatchObject([{ path }]);
});

test('it refuses a missing reminder ID, and says what to pass', () => {
  expect(rescheduleReminderInput.safeParse({ dueAtMs: 5 }).error?.issues).toMatchObject([
    {
      path: ['reminderID'],
      message: 'set reminderID to the ID that reminders.set or reminders.list returned',
    },
  ]);
});

test('it refuses an unknown field and names it', () => {
  expect(
    rescheduleReminderInput.safeParse({ reminderID: 'r-1', dueAtMs: 5, repeat: 'daily' }).error
      ?.issues,
  ).toMatchObject([{ path: [], message: 'remove repeat; send only reminderID and dueAtMs' }]);
});
