import { expect, test } from 'bun:test';
import { parseReminderIDInput } from './parse-reminder-id-input.ts';

test('it accepts a reminder ID', () => {
  expect(parseReminderIDInput({ reminderID: 'r-1' })).toStrictEqual({
    kind: 'valid',
    input: { reminderID: 'r-1' },
  });
});

test.each([
  ['a non-object', 7, 'send an object with reminderID'],
  [
    'a missing reminder ID',
    {},
    'set reminderID to the ID that reminders.set or reminders.list returned',
  ],
  [
    'a numeric reminder ID',
    { reminderID: 7 },
    'set reminderID to the ID that reminders.set or reminders.list returned',
  ],
  ['an unknown field', { reminderID: 'r-1', all: true }, 'remove all; send only reminderID'],
])('it refuses %s', (_name, input, issue) => {
  expect(parseReminderIDInput(input)).toStrictEqual({ kind: 'invalid', issue });
});
