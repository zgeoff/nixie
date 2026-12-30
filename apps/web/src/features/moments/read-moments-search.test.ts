import { expect, test } from 'bun:test';
import { readMomentsSearch } from './read-moments-search.ts';

test.each([
  ['words', { query: 'watering', page: 2 }, { query: 'watering' }],
  ['the retired flag', { retired: true }, { retired: true }],
  ['whose moments', { whose: 'system' }, { whose: 'system' }],
  ['empty words and a flag of another type', { query: '', retired: 'yes' }, {}],
])('it reads %s from the address bar', (_case, search, expected) => {
  expect(readMomentsSearch(search)).toStrictEqual(expected);
});
