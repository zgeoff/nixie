import { expect, test } from 'bun:test';
import { getNextDate } from './get-next-date.ts';

test.each([
  ['a plain day', '2026-11-04T09:00:00Z', 'UTC', '2026-11-05'],
  ['the last hour of a year', '2026-12-31T23:30:00Z', 'UTC', '2027-01-01'],
  ['a day of 25 hours', '2026-04-04T13:10:00Z', 'Australia/Sydney', '2026-04-06'],
  [
    'the evening before a day of 23 hours',
    '2026-10-03T13:30:00Z',
    'Australia/Sydney',
    '2026-10-04',
  ],
  [
    'the day before a date that the zone skips',
    '2011-12-29T12:00:00Z',
    'Pacific/Apia',
    '2011-12-31',
  ],
])('it gives the date after %s', (_, at, zone, date) => {
  expect(getNextDate(Date.parse(at), zone)).toBe(date);
});
