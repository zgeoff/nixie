import { expect, test } from 'bun:test';
import { parsePrice } from './parse-price.ts';

test.each([
  ['0.009', 0.009],
  [' $0.000032 ', 0.000032],
  ['2', 2],
  ['0', 0],
  ['0.00', 0],
])('it reads %p as %p dollars', (text, expected) => {
  expect(parsePrice(text)).toBe(expected);
});

test.each([[''], ['free'], ['-1'], ['1e-5'], ['0,009'], ['0.']])(
  'it reads no price from %p',
  (text) => {
    expect(parsePrice(text)).toBeNull();
  },
);
