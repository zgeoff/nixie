import { expect, test } from 'bun:test';
import { pickPauseMs } from './pick-pause-ms.ts';

test.each([
  ['no pause for a reply that asks for none', 200, '30', null],
  ['the seconds that a site asks for', 429, '30', 30_000],
  ['the time that a site names', 503, 'Tue, 01 Jan 2030 00:02:00 GMT', 120_000],
  ['5 minutes when a site names no time', 429, null, 300_000],
  ['5 minutes for a time that means nothing', 503, 'soon', 300_000],
  ['a second for a time that has passed', 503, 'Mon, 31 Dec 2029 23:00:00 GMT', 1000],
  ['a day at most', 429, '99999999', 86_400_000],
])('it gives %s', (_what, status, retryAfter, pauseMs) => {
  expect(pickPauseMs(status, retryAfter, Date.UTC(2030, 0, 1))).toBe(pauseMs);
});
