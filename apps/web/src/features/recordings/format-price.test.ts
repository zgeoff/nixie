import { expect, test } from 'bun:test';
import { formatPrice } from './format-price.ts';

test.each([
  [0.000032, '0.000032'],
  [0.00000096, '0.00000096'],
  [0.009, '0.009'],
  [2, '2'],
  [10, '10'],
  [0, '0'],
])('it writes the price %p as %s', (dollars, expected) => {
  expect(formatPrice(dollars)).toBe(expected);
});
