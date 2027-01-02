import { expect, test } from 'bun:test';
import { parseCardExpiry } from './parse-card-expiry.ts';

test.each([
  ['04/31', Date.UTC(2031, 4, 1)],
  ['4/2031', Date.UTC(2031, 4, 1)],
  [' 12 / 31 ', Date.UTC(2032, 0, 1)],
])('it reads the end of the month in %s', (text, endsAtMs) => {
  expect(parseCardExpiry(text)).toStrictEqual({ endsAtMs });
});

test.each(['soon', '00/31', '13/31', '04/1', '04-31', '2031-04', '04/0099', '04/0031', ''])(
  'it reads no month in "%s"',
  (text) => {
    expect(parseCardExpiry(text)).toBeNull();
  },
);
