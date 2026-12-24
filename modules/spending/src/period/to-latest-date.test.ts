import { expect, test } from 'bun:test';
import { toLatestDate } from './to-latest-date.ts';

test.each([
  ['2026-11-04T09:59:00Z', '2026-11-06'],
  ['2026-11-04T10:00:00Z', '2026-11-07'],
])('it gives the date 2 days after the latest one anywhere at %s', (at, expected) => {
  expect(toLatestDate(Date.parse(at))).toBe(expected);
});
