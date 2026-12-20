import { expect, test } from 'bun:test';
import { pickNextMidnight } from './pick-next-midnight.ts';

test.each([
  [
    'the midnight that starts tomorrow in the zone',
    '2031-03-03T09:00:00Z',
    'Australia/Sydney',
    '2031-03-03T13:00:00.000Z',
  ],
  [
    'the next midnight a minute after one',
    '2031-03-04T00:01:00Z',
    'UTC',
    '2031-03-05T00:00:00.000Z',
  ],
  [
    'the midnight after a clock change, at the new offset',
    '2031-10-05T12:00:00Z',
    'Australia/Sydney',
    '2031-10-05T13:00:00.000Z',
  ],
  [
    'the midnight before a clock change, at the old offset',
    '2031-04-05T05:00:00Z',
    'Australia/Sydney',
    '2031-04-05T13:00:00.000Z',
  ],
])('#pickNextMidnight gives %s', (_case, at, zone, expected) => {
  const midnightMs = pickNextMidnight(Date.parse(at), zone);

  expect(new Date(midnightMs).toISOString()).toBe(expected);
});
