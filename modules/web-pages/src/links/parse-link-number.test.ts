import { expect, test } from 'bun:test';
import { parseLinkNumber } from './parse-link-number.ts';

test.each([
  ['L12', 12],
  ['l12', 12],
  [' [L12] ', 12],
  ['[L40 · tides.test/docs/…]', 40],
  ['L40 · tides.test', 40],
  ['12', null],
  ['pag_7k2m', null],
  ['https://tides.test/L12', null],
  ['L12 L13', null],
  ['', null],
])('it reads the link ID %p as %p', (text, number) => {
  expect(parseLinkNumber(text)).toBe(number);
});
