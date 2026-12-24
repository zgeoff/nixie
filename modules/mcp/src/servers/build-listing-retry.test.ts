import { expect, test } from 'bun:test';
import { buildListingRetry } from './build-listing-retry.ts';

test.each([
  ['a minute after the first failure', undefined, 1, 65_000],
  ['two minutes after the second', { failures: 1, error: 'late', retryAtMs: 0 }, 2, 125_000],
  ['an hour at most', { failures: 40, error: 'late', retryAtMs: 0 }, 41, 3_605_000],
])('it waits %s, and keeps the newest error', (_name, previous, failures, retryAtMs) => {
  const retry = buildListingRetry(previous, 'refused', 5000);

  expect(retry).toStrictEqual({ failures, error: 'refused', retryAtMs });
});
