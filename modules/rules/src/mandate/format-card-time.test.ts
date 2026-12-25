import { expect, test } from 'bun:test';
import { formatCardTime } from './format-card-time.ts';

test.each([
  ['midnight in the zone', Date.UTC(2031, 2, 3, 13), 'Australia/Sydney', 'Tue 4 Mar 2031 at 00:00'],
  ['an afternoon in September', Date.UTC(2031, 8, 9, 14, 5), 'UTC', 'Tue 9 Sep 2031 at 14:05'],
])('it writes %s with its date, its time and its zone', (_name, atMs, zone, expected) => {
  expect(formatCardTime(atMs, zone)).toBe(`${expected} (${zone})`);
});
