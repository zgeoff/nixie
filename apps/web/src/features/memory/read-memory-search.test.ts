import { expect, test } from 'bun:test';
import { readMemorySearch } from './read-memory-search.ts';
import type { MemorySearch } from './types.ts';

test.each<[string, Record<string, unknown>, MemorySearch]>([
  [
    'words and an opened item',
    { query: 'fern', item: 'item-1' },
    { query: 'fern', item: 'item-1' },
  ],
  [
    'a topic of one subject',
    { topic: 'Garden', subject: 'shared' },
    { topic: 'Garden', subject: 'shared' },
  ],
  ['a list', { view: 'retired' }, { view: 'retired' }],
  ['all active memories', { view: 'active' }, { view: 'active' }],
  ['a list the page does not have', { view: 'weather', subject: 'cat' }, {}],
  ['empty words', { query: '' }, {}],
  ['an item that is not text', { item: 3 }, {}],
])('it reads %s from the address bar', (_case, search, expected) => {
  expect(readMemorySearch(search)).toStrictEqual(expected);
});
