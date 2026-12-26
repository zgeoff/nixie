import { expect, test } from 'bun:test';
import { isOwnerRetry } from './is-owner-retry.ts';

test.each([
  { name: 'nobody asked for one', retryAtMs: null, attemptAtMs: 5, isRetry: false },
  { name: 'an attempt began since', retryAtMs: 4, attemptAtMs: 5, isRetry: false },
  { name: 'none began since', retryAtMs: 6, attemptAtMs: 5, isRetry: true },
])('it says $isRetry when $name', (row) => {
  expect(
    isOwnerRetry({ owner_retry_at_ms: row.retryAtMs, last_attempt_at_ms: row.attemptAtMs }),
  ).toBe(row.isRetry);
});
