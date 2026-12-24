import { expect, test } from 'bun:test';
import { formatDay } from './format-day.ts';

test.each([
  ['2026-11-04', '4 November'],
  ['2027-01-01', '1 January 2027'],
])('it names %s on 3 November 2026 as %s', (date, words) => {
  expect(formatDay(date, '2026-11-03')).toBe(words);
});
