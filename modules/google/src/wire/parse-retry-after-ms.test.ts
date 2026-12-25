import { expect, test } from 'bun:test';
import { parseRetryAfterMs } from './parse-retry-after-ms.ts';

test.each([
  ['no header', null, null],
  ['seconds', '4', 4000],
  ['seconds with spaces', ' 4 ', 4000],
  ['a date', 'Fri, 08 Jan 2027 09:00:30 GMT', 30_000],
  ['a date that passed', 'Fri, 08 Jan 2027 08:00:00 GMT', 0],
  ['text that is neither', 'soon', null],
])('it reads %s', (_title, header, expected) => {
  const retryAfterMs = parseRetryAfterMs(header, Date.parse('2027-01-08T09:00:00Z'));

  expect(retryAfterMs).toBe(expected);
});
