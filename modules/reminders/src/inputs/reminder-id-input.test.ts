import { expect, test } from 'bun:test';
import { reminderIDInput } from './reminder-id-input.ts';

test('it accepts a reminder ID', () => {
  expect(reminderIDInput.safeParse({ reminderID: 'r-1' })).toStrictEqual<unknown>({
    success: true,
    data: { reminderID: 'r-1' },
  });
});

test.each([
  ['a non-object', 7, []],
  ['a missing reminder ID', {}, ['reminderID']],
  ['a numeric reminder ID', { reminderID: 7 }, ['reminderID']],
])('it refuses %s at the field it names', (_name, input, path) => {
  expect(reminderIDInput.safeParse(input).error?.issues).toMatchObject([{ path }]);
});

test.each([
  ['a missing reminder ID', {}],
  ['a numeric reminder ID', { reminderID: 7 }],
  ['an empty reminder ID', { reminderID: '' }],
])('it refuses %s, and says what to pass', (_name, input) => {
  expect(reminderIDInput.safeParse(input).error?.issues).toMatchObject([
    {
      path: ['reminderID'],
      message: 'set reminderID to the ID that reminders_set or reminders_list returned',
    },
  ]);
});

test('it refuses an unknown field and names it', () => {
  expect(reminderIDInput.safeParse({ reminderID: 'r-1', all: true }).error?.issues).toMatchObject([
    { path: [], message: 'remove all; send only reminderID' },
  ]);
});
