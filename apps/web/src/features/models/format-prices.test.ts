import { expect, test } from 'bun:test';
import { formatPrices } from './format-prices.ts';

test.each([
  [{ input: 0.25, output: 10 }, '$0.25 in and $10 out per million tokens'],
  [null, 'Price unknown'],
])('it says what a model costs at %j', (prices, text) => {
  expect(formatPrices(prices)).toBe(text);
});
