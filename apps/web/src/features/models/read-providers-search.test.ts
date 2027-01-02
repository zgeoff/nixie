import { expect, test } from 'bun:test';
import { readProvidersSearch } from './read-providers-search.ts';

test.each([
  [{}, {}],
  [{ account: 'grove' }, { account: 'grove' }],
  [{ provider: 'orchard', other: 'x' }, { provider: 'orchard' }],
  [{ account: 7, provider: ['orchard'] }, {}],
])('it reads %j', (search, expected) => {
  expect(readProvidersSearch(search)).toStrictEqual(expected);
});
