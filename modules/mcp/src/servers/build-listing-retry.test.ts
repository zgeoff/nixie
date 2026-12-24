import { expect, test } from 'bun:test';
import { buildListingRetry } from './build-listing-retry.ts';

test.each([
  ['a minute after the first failure', 0, 60_000],
  ['two minutes after the second', 1, 120_000],
  ['an hour at most', 40, 3_600_000],
])('it waits %s', (_name, earlier, waitMs) => {
  const previous = earlier === 0 ? undefined : { failures: earlier, retryAtMs: 0, error: 'late' };

  expect(buildListingRetry(previous, 'refused', 5000)).toStrictEqual({
    failures: earlier + 1,
    retryAtMs: 5000 + waitMs,
    error: 'refused',
  });
});
