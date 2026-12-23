import { expect, test } from 'bun:test';
import { pickRetryDelay } from './pick-retry-delay.ts';

test.each([
  [1, 2000],
  [2, 4000],
  [3, 8000],
  [5, 32_000],
  [6, 60_000],
  [40, 60_000],
])('it waits, after %d failures in a row, %d ms', (failures, expected) => {
  expect(pickRetryDelay(failures)).toBe(expected);
});
