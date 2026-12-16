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
  [
    'UNAUTHORIZED',
    undefined,
    'Your session ended. Enrol this browser again with a code from nixie enrol-code.',
  ],
  [
    'ENROLMENT_CODE_INVALID',
    undefined,
    'That code is unknown, used or lapsed. Run nixie enrol-code on the host for a new one.',
  ],
  [
    'CARD_STALE',
    undefined,
    'This call changed after you opened it, so nothing ran. Check the new card, then answer.',
  ],
  [
    'STALE_VERSION',
    undefined,
    'It changed after you opened it, so nothing changed. Check it, then try again.',
  ],
  ['WRONG_STATE', undefined, 'It moved to another state after you opened it, so nothing changed.'],
  [
    'PINNED_CORE_FULL',
    undefined,
    'The pinned core has no room for this item. Unpin another item first.',
  ],
  [
    'UNTIL_PASSED',
    { reason: 'it ended on 1 May; edit its end time first' },
    'Its end time has passed: it ended on 1 May; edit its end time first.',
  ],
  ['NOT_ACTIVE', { state: 'delivered' }, 'The reminder was already delivered, so nothing changed.'],
  ['NOT_FOUND', undefined, 'nixie has no record of it. It may be gone already.'],
  ['CLOSED', { verdict: 'reject' }, 'It was already answered: rejected.'],
  ['FILE_NOT_FOUND', undefined, 'The file is forgotten or was never sent.'],
  [
    'FILE_DAMAGED',
    { reason: 'a stored block failed its check' },
    'The file would not open: a stored block failed its check.',
  ],
  ['UNAVAILABLE', undefined, 'This nixie runs no feature for this, so nothing changed.'],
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
