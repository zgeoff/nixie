import { expect, test } from 'bun:test';
import { pickRetryAtMs } from './pick-retry-at-ms.ts';

test.each([
  [1, 60_000],
  [2, 120_000],
  [3, 240_000],
  [7, 3_600_000],
  [40, 3_600_000],
])('it waits after attempt %d for %d ms', (attempt, waitMs) => {
  expect(pickRetryAtMs(attempt, 1_800_000_000_000)).toBe(1_800_000_000_000 + waitMs);
});
