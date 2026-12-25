import { expect, test } from 'bun:test';
import { readCallsSearch } from './read-calls-search.ts';

test.each([
  [{ ring: 'call-7' }, { ring: 'call-7' }],
  [{ ring: '' }, {}],
  [{ ring: 7 }, {}],
  [{ other: 'call-7' }, {}],
])('it reads %j as %j', (search, read) => {
  expect(readCallsSearch(search)).toStrictEqual(read);
});
