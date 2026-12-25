import { expect, test } from 'bun:test';
import { wrapWords } from './wrap-words.ts';

test('it breaks the words at 100 characters, and indents each later line under the first', () => {
  expect(wrapWords(`${'a'.repeat(60)} ${'b'.repeat(40)}`, 'Food  ')).toStrictEqual([
    `Food  ${'a'.repeat(60)}`,
    `      ${'b'.repeat(40)}`,
  ]);
});

test('it cuts a word that is wider than a line', () => {
  expect(wrapWords('a'.repeat(120), 'Food  ')).toStrictEqual([
    `Food  ${'a'.repeat(94)}`,
    `      ${'a'.repeat(26)}`,
  ]);
});
