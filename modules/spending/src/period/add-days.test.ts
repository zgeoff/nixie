import { expect, test } from 'bun:test';
import { addDays } from './add-days.ts';

test.each([
  ['2026-11-04', 2, '2026-11-06'],
  ['2026-12-31', 1, '2027-01-01'],
  ['2028-02-28', 1, '2028-02-29'],
])('it counts from %s, %i days on, to %s', (date, days, expected) => {
  expect(addDays(date, days)).toBe(expected);
});
