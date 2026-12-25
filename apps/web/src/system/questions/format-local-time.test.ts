import { expect, test } from 'bun:test';
import { formatLocalTime } from './format-local-time.ts';

test.each([
  ['2031-05-09T08:00:00Z', 'Australia/Sydney', '2031-05-09T18:00'],
  ['2031-05-09T00:05:42Z', 'UTC', '2031-05-09T00:05'],
  ['2031-01-01T02:30:00Z', 'America/New_York', '2030-12-31T21:30'],
])('it writes %s on the clock of %s', (at, zone, expected) => {
  expect(formatLocalTime(Date.parse(at), zone)).toBe(expected);
});
