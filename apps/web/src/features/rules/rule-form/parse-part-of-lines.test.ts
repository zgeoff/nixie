import { expect, test } from 'bun:test';
import { parsePartOfLines } from './parse-part-of-lines.ts';

test('it reads a type alone, and an ID with its type', () => {
  expect(parsePartOfLines('threads.thread\ndesk.account acc-1')).toStrictEqual({
    cause: ['threads.thread'],
    subjects: [{ type: 'desk.account', id: 'acc-1' }],
  });
});

test('it reads no line as open on both fields', () => {
  expect(parsePartOfLines(' \n')).toStrictEqual({});
});

test.each([
  ['an ID alone', 'seed-order'],
  ['two words with no type', 'seed order'],
])('it refuses %s', (_name, text) => {
  expect(parsePartOfLines(text)).toBeNull();
});
