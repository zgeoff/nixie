import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { describeCallError } from './describe-call-error.ts';

test.each([
  [
    'HELD',
    { holdID: 'hold-1', reason: 'a note about money waits for the owner' },
    'It waits for your approval: a note about money waits for the owner. Answer it in Approvals.',
  ],
  [
    'DENIED',
    { reason: 'nobody clears the notes' },
    'A rule refuses this: nobody clears the notes.',
  ],
  ['INVALID', { issue: 'set text' }, 'nixie refused it: set text.'],
  ['STOPPED', undefined, 'nixie is stopping or has not started. Try again in a moment.'],
  ['UNAUTHORIZED', undefined, 'nixie refused the token. Sign in again.'],
  ['NOT_FOUND', undefined, 'nixie has no record of it. It may be gone already.'],
  ['CLOSED', { verdict: 'reject' }, 'It was already answered: rejected.'],
  ['INTERNAL_SERVER_ERROR', undefined, 'nixie failed to answer. Try again.'],
])('it describes a %s refusal in words the owner can act on', (code, data, expected) => {
  expect(describeCallError(new ORPCError(code, { data }))).toBe(expected);
});

test('it describes a failed connection as unreachable', () => {
  expect(describeCallError(new TypeError('Failed to fetch'))).toBe(
    'nixie could not be reached. Check the connection, then try again.',
  );
});

test('it says no reason was given when a refusal carries none', () => {
  expect(describeCallError(new ORPCError('DENIED', { data: { reason: '' } }))).toBe(
    'A rule refuses this: no reason given.',
  );
});
