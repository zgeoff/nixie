import { expect, test } from 'bun:test';
import { buildPollRetry } from './build-poll-retry.ts';

test.each([
  [1, 60_000],
  [2, 120_000],
  [10, 3_600_000],
])('it waits after failure %d in a row for %d ms', (failures, waitMs) => {
  const previous = { connectedBy: 'act', failures: failures - 1, retryAtMs: 0 };
  const retry = buildPollRetry(previous, { connectedBy: 'act', nowMs: 1000 });

  expect(retry).toStrictEqual({ connectedBy: 'act', failures, retryAtMs: 1000 + waitMs });
});
