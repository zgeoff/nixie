import { expect, test } from 'bun:test';
import { pickHomePath } from './pick-home-path.ts';

test.each([
  { last: 'orchard', newest: 'loft', expected: '/threads/orchard' },
  { last: 'orchard', newest: null, expected: '/threads/orchard' },
  { last: null, newest: 'loft', expected: '/threads/loft' },
  { last: null, newest: null, expected: '/threads/new' },
])('it picks $expected for the last thread $last and the newest $newest', (row) => {
  expect(pickHomePath(row.last, row.newest)).toBe(row.expected);
});
