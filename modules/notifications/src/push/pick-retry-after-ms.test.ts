import { expect, test } from 'bun:test';
import { pickRetryAfterMs } from './pick-retry-after-ms.ts';

test.each([
  { title: 'the seconds it names', header: '7', waitMs: 7000 },
  {
    title: 'the time until the date it names',
    header: 'Wed, 05 Mar 2031 09:01:00 GMT',
    waitMs: 60_000,
  },
  {
    title: 'no wait for a date that has passed',
    header: 'Wed, 05 Mar 2031 08:00:00 GMT',
    waitMs: 0,
  },
  { title: '5 minutes at most', header: '86400', waitMs: 300_000 },
  { title: '30 seconds when it names none', header: null, waitMs: 30_000 },
  { title: '30 seconds for words that are no time', header: 'soon', waitMs: 30_000 },
])('it gives $title', (row) => {
  expect(pickRetryAfterMs(row.header, Date.parse('2031-03-05T09:00:00Z'))).toBe(row.waitMs);
});
