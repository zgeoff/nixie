import { expect, test } from 'bun:test';
import { parsePrice } from './parse-price.ts';

test.each([
  ['0.04', 0.04],
  [' $0.07 ', 0.07],
  ['100', 100],
  ['0', undefined],
  ['101', undefined],
  ['4 cents', undefined],
  ['$', undefined],
  ['', null],
  [' ', null],
])('it reads "%s" as %p', (text, dollars) => {
  expect(parsePrice(text)).toBe(dollars);
});
