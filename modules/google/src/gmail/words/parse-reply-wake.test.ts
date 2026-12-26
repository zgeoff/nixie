import { expect, test } from 'bun:test';
import { parseReplyWake } from './parse-reply-wake.ts';

test.each([
  ['1m', 60_000],
  ['60s', 60_000],
  ['90s', 90_000],
  ['120000ms', 120_000],
  ['36h', 36 * 60 * 60_000],
  ['3650d', 3650 * 24 * 60 * 60_000],
])('it reads %s', (text, lengthMs) => {
  expect(parseReplyWake(text)).toBe(lengthMs);
});

test.each(['0m', '59s', '59999ms', '3651d', '1w', '1.5h', '-1d', ' 1d', '7 days', 'off', ''])(
  'it reads no length in %j',
  (text) => {
    expect(parseReplyWake(text)).toBeNull();
  },
);
