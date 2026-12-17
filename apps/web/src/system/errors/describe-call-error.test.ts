import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { ActionFailureError } from '../act/action-failure-error.ts';
import type { UnfinishedResult } from '../types.ts';
import { describeCallError } from './describe-call-error.ts';

test.each([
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
  ['NOT_FOUND', undefined, 'nixie has no record of it. It may be gone already.'],
  ['NOT_A_FILE', undefined, 'nixie has no file for this.'],
  [
    'NOT_DONE',
    {
      kind: 'refused',
      actionID: 'a-1',
      refusal: { kind: 'not-found' },
      sentence: 'The file is forgotten or was never sent.',
    },
    'The file is forgotten or was never sent.',
  ],
  [
    'NOT_DONE',
    { kind: 'stopped', hasBegun: false },
    'nixie is stopping or has not started. Try again in a moment.',
  ],
  [
    'NOT_DONE',
    { kind: 'stopped' },
    'nixie stopped partway through, so part of it may have run. Check what it did; nixie will not run it again on its own.',
  ],
  ['INTERNAL_SERVER_ERROR', undefined, 'nixie failed to answer. Try again.'],
])('it describes a %s answer in words the owner can act on', (code, data, expected) => {
  expect(describeCallError(new ORPCError(code, { data }))).toBe(expected);
});

test.each<[UnfinishedResult, string]>([
  [
    { kind: 'asked', actionID: 'a-1', questionID: 'q-1', shortID: 'q1' },
    'It waits for your approval. Answer it in Approvals.',
  ],
  [
    { kind: 'denied', actionID: 'a-1', reason: { text: 'nobody clears the notes', credits: [] } },
    'A rule refuses this: nobody clears the notes.',
  ],
  [
    { kind: 'invalid', issues: [{ path: ['text'], message: 'set text' }] },
    'nixie refused it: set text.',
  ],
  [
    {
      kind: 'refused',
      actionID: 'a-1',
      refusal: { kind: 'delivered' },
      sentence: 'The reminder was already delivered, so nothing changed.',
    },
    'The reminder was already delivered, so nothing changed.',
  ],
  [
    { kind: 'refused', actionID: 'a-1', refusal: { message: 'the pot is full' } },
    'nixie refused it: the pot is full.',
  ],
  [{ kind: 'rejected', actionID: 'a-1', byActorID: 'owner-1' }, 'You rejected it, so nothing ran.'],
  [
    {
      kind: 'withdrawn',
      actionID: 'a-1',
      by: { kind: 'stop', cause: { type: 'thread', id: 't-1' } },
    },
    'It was withdrawn before it ran, so nothing changed.',
  ],
  [
    { kind: 'expired', actionID: 'a-1', source: 'policy' },
    'Nobody answered it in time, so nothing ran.',
  ],
  [
    { kind: 'unreachable', operation: 'garden.water' },
    'This nixie runs no feature for this, so nothing changed.',
  ],
  [
    { kind: 'revoked', cause: { type: 'thread', id: 't-1' } },
    'What it ran for was stopped, so nothing ran.',
  ],
  [
    { kind: 'failed', actionID: 'a-1', reason: 'the disk is full' },
    'It failed when it ran: the disk is full.',
  ],
  [
    { kind: 'stopped', hasBegun: true },
    'nixie stopped partway through, so part of it may have run. Check what it did; nixie will not run it again on its own.',
  ],
])('it describes an action that ended %o', (result, expected) => {
  expect(describeCallError(new ActionFailureError('garden.water', result))).toBe(expected);
});

test('it describes a failed connection as unreachable', () => {
  expect(describeCallError(new TypeError('Failed to fetch'))).toBe(
    'nixie could not be reached. Check the connection, then try again.',
  );
});

test('it says no reason was given when a denial carries none', () => {
  expect(
    describeCallError(
      new ActionFailureError('garden.water', {
        kind: 'denied',
        actionID: 'a-1',
        reason: { text: '', credits: [] },
      }),
    ),
  ).toBe('A rule refuses this: no reason given.');
});

test('it says no reason was given when a refusal carries no sentence and no message', () => {
  expect(
    describeCallError(
      new ActionFailureError('garden.water', {
        kind: 'refused',
        actionID: 'a-1',
        refusal: { kind: 'x' },
      }),
    ),
  ).toBe('nixie refused it: no reason given.');
});
