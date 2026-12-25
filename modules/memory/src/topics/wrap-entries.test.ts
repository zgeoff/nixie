import { expect, test } from 'bun:test';
import { wrapEntries } from './wrap-entries.ts';

test('it breaks a line of 100 characters between entries, and indents each later line', () => {
  expect(wrapEntries(['a'.repeat(60), 'b'.repeat(40), 'c'], 'Food  ')).toStrictEqual([
    `Food  ${'a'.repeat(60)} ·`,
    `      ${'b'.repeat(40)} · c`,
  ]);
});

test('it keeps an entry that is wider than a line whole', () => {
  expect(wrapEntries(['a b '.repeat(30)], 'Food  ')).toStrictEqual([`Food  ${'a b '.repeat(30)}`]);
});
