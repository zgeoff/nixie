import { expect, test } from 'bun:test';
import { splitWords } from './split-words.ts';

test('it keeps the function words of a message, and drops its punctuation', () => {
  expect(splitWords('Book the table, before dawn!')).toStrictEqual([
    'Book',
    'the',
    'table',
    'before',
    'dawn',
  ]);
});

test('it splits full-width digits and letters into the words a plain query types', () => {
  expect(splitWords('Ｒｏｏｍ ４２')).toStrictEqual(['Room', '42']);
});
