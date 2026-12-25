import { expect, test } from 'bun:test';
import { formatDate } from './format-date.ts';

test.each([
  ['2026-12-01', '2026-11-04', '1 December'],
  ['2027-01-01', '2026-12-04', '1 January 2027'],
  ['2026-12-31', '2027-01-02', '31 December 2026'],
])('it writes %s on %s as %s', (date, today, text) => {
  expect(formatDate(date, today)).toBe(text);
});
