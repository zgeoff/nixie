import { expect, test } from 'bun:test';
import { formatMonthHeading } from './format-month-heading.ts';

test.each([
  ['2026-05-04', 'May'],
  ['2025-12-31', 'December 2025'],
])('it heads %p with %p', (day, expected) => {
  expect(formatMonthHeading(day, '2026-06-01')).toBe(expected);
});
