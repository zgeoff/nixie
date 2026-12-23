import { expect, test } from 'bun:test';
import { formatDate, formatDay, formatMonth } from './format-day.ts';

test.each([
  ['2026-05-14', 'today'],
  ['2026-05-13', 'yesterday'],
  ['2026-05-12', 'Tuesday'],
  ['2026-05-08', 'Friday'],
])('#formatDay says %p as %p', (day, expected) => {
  expect(formatDay(day, '2026-05-14')).toBe(expected);
});

test('#formatDate gives the day and the month', () => {
  expect(formatDate('2026-05-04')).toBe('4 May');
});

test('#formatMonth gives the month alone', () => {
  expect(formatMonth('2026-05-04')).toBe('May');
});
