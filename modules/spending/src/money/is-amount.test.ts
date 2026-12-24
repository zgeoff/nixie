import { expect, test } from 'bun:test';
import { isAmount } from './is-amount.ts';

test.each([
  [0, true],
  [0.41, true],
  [1_000_000, true],
  [1_000_000.01, false],
  [-0.01, false],
  [Number.NaN, false],
  [Number.POSITIVE_INFINITY, false],
])('it tells whether %p is an amount of dollars', (dollars, expected) => {
  expect(isAmount(dollars)).toBe(expected);
});
