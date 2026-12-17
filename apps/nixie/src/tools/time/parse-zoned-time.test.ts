import { expect, test } from 'bun:test';
import { parseZonedTime } from './parse-zoned-time.ts';

test.each([
  ['a wall time in summer', '2027-01-01T09:00', Date.UTC(2026, 11, 31, 22)],
  ['a wall time in winter', '2027-07-01T09:00', Date.UTC(2027, 5, 30, 23)],
  ['a time with seconds', '2027-01-01T09:00:30', Date.UTC(2026, 11, 31, 22, 0, 30)],
  ['a time with milliseconds', '2027-01-01T09:00:00.250', Date.UTC(2026, 11, 31, 22, 0, 0, 250)],
  ['a time with an offset', '2027-01-01T09:00+00:00', Date.UTC(2027, 0, 1, 9)],
  ['a time in UTC', '2027-01-01T09:00Z', Date.UTC(2027, 0, 1, 9)],
  ['a time the surface printed', '2027-01-01T09:00:00+11:00 (Friday)', Date.UTC(2026, 11, 31, 22)],
  ['a year before 100', '0099-01-01T09:00Z', -59_042_962_800_000],
  [
    'a weekday of the date written with an offset',
    '2027-01-01T23:30:00+00:00 (Friday)',
    Date.UTC(2027, 0, 1, 23, 30),
  ],
  [
    'an offset with seconds',
    '1850-01-01T09:00:00+10:04:52',
    Date.UTC(1850, 0, 1, 9) - (10 * 3_600_000 + 4 * 60_000 + 52_000),
  ],
  [
    'the later of two passes with its offset',
    '2027-04-04T02:30+10:00',
    Date.UTC(2027, 3, 3, 16, 30),
  ],
])('it reads %s', (_, text, atMs) => {
  expect(parseZonedTime(text, 'Australia/Sydney')).toStrictEqual({ kind: 'time', atMs });
});

test.each([
  [
    'words',
    'tomorrow at nine',
    'must be a date and time such as 2027-01-01T09:00, read in Australia/Sydney',
  ],
  [
    'a date that does not exist',
    '2027-02-30T09:00',
    'names a date, time or offset that does not exist',
  ],
  ['seconds past 59', '2027-01-01T09:00:75', 'names a date, time or offset that does not exist'],
  ['an hour past 23', '2027-01-01T24:00', 'names a date, time or offset that does not exist'],
  [
    'an offset past 23 hours',
    '2027-01-01T09:00+99:00',
    'names a date, time or offset that does not exist',
  ],
  [
    'offset minutes past 59',
    '2027-01-01T09:00+10:99',
    'names a date, time or offset that does not exist',
  ],
  [
    'a time the clocks skip',
    '2027-10-03T02:30',
    'is skipped when clocks change in Australia/Sydney; pick another time',
  ],
  [
    'a time the clocks pass twice',
    '2027-04-04T02:30',
    'happens twice when clocks change in Australia/Sydney; add the UTC offset you mean',
  ],
  [
    'a weekday that does not match the date',
    '2027-01-01T09:00 (Monday)',
    "gives a weekday that is not the date's weekday",
  ],
])('it refuses %s', (_, text, message) => {
  expect(parseZonedTime(text, 'Australia/Sydney')).toStrictEqual({ kind: 'invalid', message });
});
