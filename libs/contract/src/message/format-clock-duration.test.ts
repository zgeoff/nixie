import { expect, test } from 'bun:test';
import { formatClockDuration } from './format-clock-duration';

test.each([
  [214, '3:34'],
  [5, '0:05'],
  [3600, '1:00:00'],
  [3725, '1:02:05'],
])('#formatClockDuration shows %i seconds as %s', (seconds, shown) => {
  expect(formatClockDuration(seconds)).toBe(shown);
});
