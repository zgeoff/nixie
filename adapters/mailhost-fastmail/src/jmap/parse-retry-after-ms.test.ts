import { expect, test } from 'bun:test';
import { parseRetryAfterMs } from './parse-retry-after-ms.ts';

test.each([
  ['120', 120_000],
  ['Fri, 01 Jan 2027 00:01:00 GMT', 60_000],
  ['Thu, 31 Dec 2026 00:00:00 GMT', 0],
  ['soon', null],
  ['', null],
])('it reads the wait from %j', (value, waitMs) => {
  const headers = new Headers({ 'retry-after': value });

  expect(parseRetryAfterMs(headers, Date.parse('2027-01-01T00:00:00Z'))).toBe(waitMs);
});
