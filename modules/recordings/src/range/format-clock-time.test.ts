import { expect, test } from 'bun:test';
import { formatClockTime } from './format-clock-time.ts';

test.each([
  [0, '0:00'],
  [95, '1:35'],
  [1200, '20:00'],
  [3725, '1:02:05'],
])('it writes %i seconds as %s', (seconds, text) => {
  expect(formatClockTime(seconds)).toBe(text);
});
