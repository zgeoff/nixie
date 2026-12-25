import { expect, test } from 'bun:test';
import { pickDayStart } from './read-retire-date.ts';

test.each([
  ['2031-07-01', 'Australia/Sydney', '2031-06-30T14:00:00.000Z'],
  ['2031-07-01', 'America/New_York', '2031-07-01T04:00:00.000Z'],
  ['2031-07-01', 'Pacific/Kiritimati', '2031-06-30T10:00:00.000Z'],

  // the clock skips midnight on this day
  ['2031-09-07', 'America/Santiago', '2031-09-07T04:00:00.000Z'],
])('it starts %s in %s at %s', (date, zone, start) => {
  expect(new Date(pickDayStart(date, zone)).toISOString()).toBe(start);
});
