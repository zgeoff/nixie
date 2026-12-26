import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { ActionFailureError } from '../act/action-failure-error.ts';
import { SendEndingError } from '../act/send-ending-error.ts';
import { shouldRetryQuery } from './should-retry-query.ts';

test.each([
  ['STOPPED', 0, true],
  ['STOPPED', 19, true],
  ['STOPPED', 20, false],
  ['INTERNAL_SERVER_ERROR', 0, true],
  ['INTERNAL_SERVER_ERROR', 1, false],
  ['UNAUTHORIZED', 0, false],
  ['SESSION_LOCKED', 0, false],
])('it retries %s after %i failures: %p', (code, failureCount, expected) => {
  expect(shouldRetryQuery(failureCount, new ORPCError(code))).toBe(expected);
});

test.each([
  [19, true],
  [20, false],
])('it retries a read that never reached nixie after %i failures: %p', (failureCount, expected) => {
  expect(shouldRetryQuery(failureCount, new TypeError('Failed to fetch'))).toBe(expected);
});

test.each([
  [
    'unreachable',
    new ActionFailureError('garden.list', { kind: 'unreachable', operation: 'garden.list' }),
  ],
  [
    'refused',
    new ActionFailureError('garden.list', {
      kind: 'refused',
      actionID: 'action-1',
      refusal: { code: 'missing' },
    }),
  ],
  ['sending', new SendEndingError('garden.list', 'sending')],
  ['sent', new SendEndingError('garden.list', 'sent')],
])('it never retries a read that nixie answered %s', (_kind, error) => {
  expect(shouldRetryQuery(0, error)).toBe(false);
});
