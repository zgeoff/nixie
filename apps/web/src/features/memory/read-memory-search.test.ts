import { expect, test } from 'bun:test';
import { readMemorySearch } from './read-memory-search.ts';

test.each([
  [
    'words and an opened item',
    { query: 'fern', item: 'item-1' },
    { query: 'fern', item: 'item-1' },
  ],
  ['empty words', { query: '' }, {}],
  ['an item that is not text', { item: 3 }, {}],
])('it reads %s from the address bar', (_case, search, expected) => {
  expect(readMemorySearch(search)).toStrictEqual(expected);
});
