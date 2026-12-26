import { expect, test } from 'bun:test';
import { hasFirstTryEnded } from './has-first-try-ended.ts';

test.each([
  {
    name: 'waits for a read on its first try',
    read: { isFetched: false, failureCount: 0, fetchStatus: 'fetching' },
    expected: false,
  },
  {
    name: 'waits for a first read that a live event cancelled, to start it again',
    read: { isFetched: false, failureCount: 0, fetchStatus: 'idle' },
    expected: false,
  },
  {
    name: 'ends once the read loads or fails for good',
    read: { isFetched: true, failureCount: 0, fetchStatus: 'idle' },
    expected: true,
  },
  {
    name: 'ends once the first try fails, while the read tries again',
    read: { isFetched: false, failureCount: 1, fetchStatus: 'fetching' },
    expected: true,
  },
  {
    name: 'ends when the browser is offline and sends nothing',
    read: { isFetched: false, failureCount: 0, fetchStatus: 'paused' },
    expected: true,
  },
] as const)('it $name', (row) => {
  expect(hasFirstTryEnded(row.read)).toBe(row.expected);
});
