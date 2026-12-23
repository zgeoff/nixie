import { expect, test } from 'bun:test';
import { formatDay } from './format-day.ts';

test.each([
  ['2026-05-14', 'today'],
  ['2026-05-13', 'yesterday'],
  ['2026-05-12', 'Tuesday'],
  ['2026-05-08', 'Friday'],
  ['2026-05-07', '7 May'],
])('it says %p as %p', (day, expected) => {
  expect(formatDay(day, '2026-05-14')).toBe(expected);
});
