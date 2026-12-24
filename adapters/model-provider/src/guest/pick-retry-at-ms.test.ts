import { expect, test } from 'bun:test';
import { pickRetryAtMs } from './pick-retry-at-ms.ts';

test.each([
  { name: 'a count of seconds', headers: { 'retry-after': '30' }, at: 1_030_000 },
  {
    name: 'a count of milliseconds, ahead of the seconds beside it',
    headers: { 'retry-after-ms': '1500', 'retry-after': '30' },
    at: 1_001_500,
  },
  {
    name: 'a date',
    headers: { 'retry-after': 'Thu, 01 Jan 1970 01:00:00 GMT' },
    at: 3_600_000,
  },
  { name: 'no header', headers: {}, at: null },
  { name: 'a header it cannot read', headers: { 'retry-after': 'soon' }, at: null },
  {
    name: 'a date that has passed',
    headers: { 'retry-after': 'Thu, 01 Jan 1970 00:00:01 GMT' },
    at: null,
  },
])('it reads $name', (row) => {
  expect(pickRetryAtMs(new Headers(row.headers), 1_000_000)).toBe(row.at);
});
