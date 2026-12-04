import { expect, test } from 'bun:test';
import { isSealedStale } from './is-sealed-stale';

test.each([
  {
    title: 'a locked entry whose key is the one that sealed the secret',
    entry: { is_locked: 1, secret_key_id: 'key-a' },
    expectedKeyID: 'key-a',
    isStale: false,
  },
  {
    title: 'a locked entry that was unlocked and locked again under another key',
    entry: { is_locked: 1, secret_key_id: 'key-b' },
    expectedKeyID: 'key-a',
    isStale: true,
  },
  {
    title: 'an entry that was unlocked after the secret was sealed under its key',
    entry: { is_locked: 0, secret_key_id: 'key-c' },
    expectedKeyID: 'key-a',
    isStale: true,
  },
  {
    title: 'an entry that was not locked and still is not',
    entry: { is_locked: 0, secret_key_id: 'key-a' },
    expectedKeyID: null,
    isStale: false,
  },
  {
    title: 'an entry that was not locked and was locked since',
    entry: { is_locked: 1, secret_key_id: 'key-b' },
    expectedKeyID: null,
    isStale: true,
  },
])('#isSealedStale reports $title as stale: $isStale', (row) => {
  expect(isSealedStale(row.entry, row.expectedKeyID)).toBe(row.isStale);
});
