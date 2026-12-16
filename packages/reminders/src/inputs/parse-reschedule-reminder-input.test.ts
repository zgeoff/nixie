import { expect, test } from 'bun:test';
import { parseRescheduleReminderInput } from './parse-reschedule-reminder-input.ts';

test('it accepts a reminder ID and a due time', () => {
  expect(parseRescheduleReminderInput({ reminderID: 'r-1', dueAtMs: 5 })).toStrictEqual({
    kind: 'valid',
    input: { reminderID: 'r-1', dueAtMs: 5 },
  });
});

test.each([
  [
    'a missing reminder ID',
    { dueAtMs: 5 },
    'set reminderID to the ID that reminders.set or reminders.list returned',
  ],
  [
    'an empty reminder ID',
    { reminderID: '', dueAtMs: 5 },
    'set reminderID to the ID that reminders.set or reminders.list returned',
  ],
  [
    'a missing due time',
    { reminderID: 'r-1' },
    'set dueAtMs to whole milliseconds since 1970-01-01T00:00Z',
  ],
  [
    'an unknown field',
    { reminderID: 'r-1', dueAtMs: 5, repeat: 'daily' },
    'remove repeat; send only reminderID and dueAtMs',
  ],
])('it refuses %s', (_name, input, issue) => {
  expect(parseRescheduleReminderInput(input)).toStrictEqual({ kind: 'invalid', issue });
});
