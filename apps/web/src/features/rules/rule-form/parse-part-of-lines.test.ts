import { expect, test } from 'bun:test';
import { parsePartOfLines } from './parse-part-of-lines.ts';

test('it reads a type, an ID alone, and an ID with a type of its own', () => {
  expect(parsePartOfLines('tasks.run\nseed-order\ndesk.account acc-1', 'tasks.task')).toStrictEqual(
    {
      cause: ['tasks.run'],
      subjects: [
        { type: 'tasks.task', id: 'seed-order' },
        { type: 'desk.account', id: 'acc-1' },
      ],
    },
  );
});

test('it reads no line as open on both fields', () => {
  expect(parsePartOfLines(' \n', 'tasks.task')).toStrictEqual({});
});

test.each([
  ['an ID alone when no type is implied', 'seed-order', null],
  ['two words with no type', 'seed order', 'tasks.task'],
])('it refuses %s', (_name, text, bareType) => {
  expect(parsePartOfLines(text, bareType)).toBeNull();
});
