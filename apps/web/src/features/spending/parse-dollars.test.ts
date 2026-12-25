import { expect, test } from 'bun:test';
import { parseDollars } from './parse-dollars.ts';

test.each([
  ['12.50', 12.5],
  [' $8 ', 8],
  ['0', 0],
  ['1000000', 1_000_000],
])('it reads %p as an amount', (text, dollars) => {
  expect(parseDollars(text)).toBe(dollars);
});

test.each(['', 'plenty', '-1', '12,50', '1e3', '1000001', '5 5'])(
  'it reads %p as no amount',
  (text) => {
    expect(parseDollars(text)).toBeNull();
  },
);
