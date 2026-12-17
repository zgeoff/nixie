import { expect, test } from 'bun:test';
import { pickRetryDelayMs } from './create-encoder-handle.ts';

test.each([
  [1, 5000],
  [2, 10_000],
  [4, 40_000],
  [7, 300_000],
  [12, 300_000],
])('it waits, after failed open number %p, %p ms before the next', (attempts, delayMs) => {
  expect(pickRetryDelayMs(attempts)).toBe(delayMs);
});
