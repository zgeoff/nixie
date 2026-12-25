import { expect, test } from 'bun:test';
import { pickRetryAfterMs } from './pick-retry-after-ms.ts';

test.each([
  ['seconds', { 'retry-after': '7' }, 7000],
  [
    'a date',
    {
      date: 'Mon, 23 Nov 2026 09:00:00 GMT',
      'retry-after': 'Mon, 23 Nov 2026 09:00:09 GMT',
    },
    9000,
  ],
  ['a date with nothing to count from', { 'retry-after': 'Mon, 23 Nov 2026 09:00:09 GMT' }, null],
  ['words', { 'retry-after': 'soon' }, null],
  ['nothing', {}, null],
])('it reads %s', (_, headers, waitMs) => {
  expect(pickRetryAfterMs(new Headers(headers))).toBe(waitMs);
});
