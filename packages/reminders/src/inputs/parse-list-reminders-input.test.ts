import { expect, test } from 'bun:test';
import { parseListRemindersInput } from './parse-list-reminders-input.ts';

test.each([
  ['no input', undefined, 'upcoming'],
  ['an empty object', {}, 'upcoming'],
  ['include upcoming', { include: 'upcoming' }, 'upcoming'],
  ['include all', { include: 'all' }, 'all'],
] as const)('it reads %s as include %s', (_name, input, include) => {
  expect(parseListRemindersInput(input)).toStrictEqual({ kind: 'valid', input: { include } });
});

test.each([
  ['an unknown include', { include: 'past' }, "set include to 'upcoming' or 'all'"],
  ['an unknown field', { state: 'all' }, 'remove state; list takes only include'],
])('it refuses %s', (_name, input, issue) => {
  expect(parseListRemindersInput(input)).toStrictEqual({ kind: 'invalid', issue });
});
