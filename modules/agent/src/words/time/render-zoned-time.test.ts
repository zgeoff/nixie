import { expect, test } from 'bun:test';
import { parseZonedTime } from './parse-zoned-time.ts';
import { renderZonedTime } from './render-zoned-time.ts';

test.each([
  ['Australia/Sydney', Date.UTC(2026, 11, 31, 22), '2027-01-01T09:00:00+11:00 (Friday)'],
  ['UTC', Date.UTC(2027, 0, 1, 9), '2027-01-01T09:00:00+00:00 (Friday)'],
  ['America/New_York', Date.UTC(2027, 0, 1, 14), '2027-01-01T09:00:00-05:00 (Friday)'],
  [
    'Australia/Sydney',
    Date.UTC(2026, 11, 31, 22, 0, 0, 5),
    '2027-01-01T09:00:00.005+11:00 (Friday)',
  ],
  ['UTC', Date.UTC(1969, 11, 31, 23, 59, 59, 999), '1969-12-31T23:59:59.999+00:00 (Wednesday)'],
])('it shows a moment in %s with its offset and weekday', (zone, atMs, text) => {
  expect(renderZonedTime(atMs, zone)).toBe(text);
});

test('it leaves the weekday out of an exact time, so that Date reads it', () => {
  const atMs = Date.UTC(2026, 11, 31, 22, 0, 0, 5);
  const text = renderZonedTime(atMs, 'Australia/Sydney', 'exact');

  expect([text, Date.parse(text)]).toStrictEqual(['2027-01-01T09:00:00.005+11:00', atMs]);
});

test.each([
  ['Australia/Sydney', Date.UTC(2027, 3, 3, 15, 30, 0, 1)],
  ['Australia/Sydney', Date.UTC(2027, 3, 3, 16, 30, 0, 999)],
  ['America/New_York', -86_400_001],
  ['UTC', 1_798_761_600_123],
])('it shows a moment in %s that reads back to the same millisecond', (zone, atMs) => {
  expect(parseZonedTime(renderZonedTime(atMs, zone), zone)).toStrictEqual({ kind: 'time', atMs });
});
