import { expect, test } from 'bun:test';
import { formatLocalTime } from './format-local-time.ts';

test.each([
  ['ahead of UTC', '2027-01-05T18:00:00Z', 'Europe/Paris', '2027-01-05T19:00+01:00'],
  ['level with UTC', '2027-01-05T19:00:00Z', 'Europe/Lisbon', '2027-01-05T19:00+00:00'],
  ['behind UTC', '2027-01-05T03:30:00Z', 'America/St_Johns', '2027-01-05T00:00-03:30'],
  ['on the day after', '2027-01-05T19:00:00Z', 'Australia/Sydney', '2027-01-06T06:00+11:00'],
])('it gives the time and the offset of a zone %s', (_name, at, zone, expected) => {
  expect(formatLocalTime(Date.parse(at), zone)).toBe(expected);
});
