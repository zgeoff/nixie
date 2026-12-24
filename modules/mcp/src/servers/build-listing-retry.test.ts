import { expect, test } from 'bun:test';
import { buildListingRetry } from './build-listing-retry.ts';

test.each([
  ['a minute after the first failure', undefined, { failures: 1, retryAtMs: 65_000 }],
  [
    'two minutes after the second',
    { failures: 1, retryAtMs: 0 },
    { failures: 2, retryAtMs: 125_000 },
  ],
  ['an hour at most', { failures: 40, retryAtMs: 0 }, { failures: 41, retryAtMs: 3_605_000 }],
])('it waits %s', (_name, previous, retry) => {
  expect(buildListingRetry(previous, 5000)).toStrictEqual(retry);
});
