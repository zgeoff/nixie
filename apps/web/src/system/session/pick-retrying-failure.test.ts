import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { pickRetryingFailure } from './pick-retrying-failure.ts';

test('it reports a stopping nixie while a read retries after STOPPED', () => {
  const reads = [
    { fetchStatus: 'idle' as const, fetchFailureCount: 0, fetchFailureReason: null },
    {
      fetchStatus: 'fetching' as const,
      fetchFailureCount: 2,
      fetchFailureReason: new ORPCError('STOPPED'),
    },
  ];

  expect(pickRetryingFailure(reads)).toBe('stopped');
});

test('it reports nixie out of reach while a read retries after a failed connection', () => {
  const reads = [
    {
      fetchStatus: 'fetching' as const,
      fetchFailureCount: 1,
      fetchFailureReason: new TypeError('Failed to fetch'),
    },
  ];

  expect(pickRetryingFailure(reads)).toBe('unreachable');
});

test.each([
  ['idle', 3, new ORPCError('STOPPED')],
  ['fetching', 0, null],
  ['fetching', 1, new ORPCError('INTERNAL_SERVER_ERROR')],
] as const)(
  'it reports nothing for a %s read after %i failures',
  (fetchStatus, fetchFailureCount, fetchFailureReason) => {
    expect(
      pickRetryingFailure([{ fetchStatus, fetchFailureCount, fetchFailureReason }]),
    ).toBeNull();
  },
);
