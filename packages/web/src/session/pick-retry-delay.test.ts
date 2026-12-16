import { expect, test } from 'bun:test';
import { pickRetryDelay } from './pick-retry-delay.ts';

test.each([
  [0, 1000],
  [1, 2000],
  [4, 16_000],
  [5, 30_000],
  [12, 30_000],
])('it waits after attempt %i for %i ms', (attempt, expected) => {
  expect(pickRetryDelay(attempt)).toBe(expected);
});
