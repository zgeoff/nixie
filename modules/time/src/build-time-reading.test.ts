import { expect, test } from 'bun:test';
import { buildTimeReading } from './build-time-reading.ts';

test.each([
  [
    'Europe/London',
    1_781_172_000_000,
    {
      utc: '2026-06-11T10:00:00.000Z',
      local: '2026-06-11T11:00:00+01:00',
      weekday: 'Thursday',
      timeZone: 'Europe/London',
      nowMs: 1_781_172_000_000,
    },
  ],
  [
    'Australia/Sydney',
    1_798_761_599_000,
    {
      utc: '2026-12-31T23:59:59.000Z',
      local: '2027-01-01T10:59:59+11:00',
      weekday: 'Friday',
      timeZone: 'Australia/Sydney',
      nowMs: 1_798_761_599_000,
    },
  ],
  [
    'UTC',
    0,
    {
      utc: '1970-01-01T00:00:00.000Z',
      local: '1970-01-01T00:00:00+00:00',
      weekday: 'Thursday',
      timeZone: 'UTC',
      nowMs: 0,
    },
  ],
])('it reads the time in %s with its offset and weekday', (timeZone, nowMs, reading) => {
  expect(buildTimeReading(nowMs, timeZone)).toStrictEqual(reading);
});
