import { expect, test } from 'bun:test';
import { parseRetryAfterMs } from './parse-retry-after-ms.ts';

test.each([
  { headers: { 'retry-after': '7' }, waitMs: 7000 },
  { headers: { 'retry-after': '9999999' }, waitMs: 86_400_000 },
  {
    headers: {
      date: 'Fri, 06 Nov 2026 10:00:00 GMT',
      'retry-after': 'Fri, 06 Nov 2026 10:00:05 GMT',
    },
    waitMs: 5000,
  },
  { headers: { 'retry-after': 'Fri, 06 Nov 2026 10:00:05 GMT' }, waitMs: null },
  { headers: { 'retry-after': 'soon' }, waitMs: null },
  { headers: {}, waitMs: null },
])('it reads $headers as $waitMs', (row) => {
  expect(parseRetryAfterMs(new Headers(row.headers))).toBe(row.waitMs);
});
