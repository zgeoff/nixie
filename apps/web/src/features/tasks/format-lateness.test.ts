import { expect, test } from 'bun:test';
import { formatLateness } from './format-lateness.ts';

test.each([
  [20_000, '1 minute'],
  [5 * 60_000, '5 minutes'],
  [60 * 60_000, '1 hour'],
  [125 * 60_000, '2 hours 5 minutes'],
  [24 * 60 * 60_000, '1 day'],
  [51 * 60 * 60_000, '2 days 3 hours'],
])('it says %p milliseconds as %s', (lateMs, text) => {
  expect(formatLateness(lateMs)).toBe(text);
});
