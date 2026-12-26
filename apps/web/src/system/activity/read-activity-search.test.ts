import { expect, test } from 'bun:test';
import { readActivitySearch } from './read-activity-search.ts';

test.each([
  [{ action: 'action-1' }, { action: 'action-1' }],
  [{ action: '' }, {}],
  [{ action: 7 }, {}],
  [{ action: ['action-1', 'action-2'] }, {}],
  [{}, {}],
])('it reads the action of %o as %o', (search, expected) => {
  expect(readActivitySearch(search)).toStrictEqual(expected);
});
