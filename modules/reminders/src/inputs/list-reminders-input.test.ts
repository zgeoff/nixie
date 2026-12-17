import { expect, test } from 'bun:test';
import { listRemindersInput } from './list-reminders-input.ts';

test.each([
  ['an empty object', {}, {}],
  ['include upcoming', { include: 'upcoming' }, { include: 'upcoming' }],
  ['include all', { include: 'all' }, { include: 'all' }],
] as const)('it accepts %s', (_name, input, data) => {
  expect(listRemindersInput.safeParse(input)).toStrictEqual({ success: true, data });
});

test.each([
  ['an unknown include', { include: 'past' }, ['include'], "set include to 'upcoming' or 'all'"],
  ['an unknown field', { state: 'all' }, [], 'remove state; list takes only include'],
])('it refuses %s', (_name, input, path, message) => {
  expect(listRemindersInput.safeParse(input).error?.issues).toMatchObject([{ path, message }]);
});
