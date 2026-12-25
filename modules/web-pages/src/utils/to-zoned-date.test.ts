import { expect, test } from 'bun:test';
import { toZonedDate } from './to-zoned-date.ts';

test.each([
  ['2026-11-04T23:30:00Z', 'UTC', '2026-11-04'],
  ['2026-11-04T23:30:00Z', 'Asia/Tokyo', '2026-11-05'],
  ['2026-11-04T02:30:00Z', 'America/New_York', '2026-11-03'],
])('it gives the date at %s in %s', (at, zone, date) => {
  expect(toZonedDate(Date.parse(at), zone)).toBe(date);
});
