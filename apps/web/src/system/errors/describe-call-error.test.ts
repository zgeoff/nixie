import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { ActionFailureError } from '../act/action-failure-error.ts';
import { NoAnswerError } from '../act/no-answer-error.ts';
import { SendEndingError } from '../act/send-ending-error.ts';
import { TapEndError } from '../act/tap-end-error.ts';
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
  ['SESSION_LOCKED', undefined, 'This browser is locked, so nothing changed.'],
  ['FORBIDDEN', undefined, 'This screen may not do that, so nothing changed.'],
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
  [
    { kind: 'sent', actionID: 'a-1', outcome: { kind: 'failed', reason: 'the mailbox is full' } },
    'Sending it failed: the mailbox is full.',
  ],
  [
    { kind: 'sent', actionID: 'a-1', outcome: { kind: 'unknown', attempts: 3 } },
    'Whether it went through is unknown. Check before you try it again.',
  ],
  [
    { kind: 'sent', actionID: 'a-1', outcome: { kind: 'abandoned', by: 'stop' } },
    'It did not go through, and nixie will not try to send it again.',
  ],
  [
    {
      kind: 'sent',
      actionID: 'a-1',
      outcome: { kind: 'abandoned', by: 'ruling', mayHaveGone: true },
    },
    'It may have gone through. nixie will not try to send it again.',
  ],
  [
    {
      kind: 'sent',
      actionID: 'a-1',
      outcome: { kind: 'failed', reason: 'it got no answer', mayHaveGone: true },
    },
    'It may have gone through, and nixie will not try to send it again: it got no answer. Check before you try it again.',
  ],
  [
    {
      kind: 'sent',
      actionID: 'a-1',
      outcome: { kind: 'failed', reason: 'the time to send it had passed', tooLate: true },
    },
    'The time to send it had passed, so it did not go through.',
  ],
])('it describes an action that ended %o', (result, expected) => {
  expect(describeCallError(new ActionFailureError('garden.water', result))).toBe(expected);
});

test.each([
  ['sent', 'nixie sent it. It has nothing to show here.'],
  ['sending', 'nixie is still sending it. Activity shows the result when it comes.'],
] as const)('it describes a read that ended as a send %s', (ending, expected) => {
  expect(describeCallError(new SendEndingError('garden.list', ending))).toBe(expected);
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

test('it says that nixie may have done what it never answered, and that a second press is safe', () => {
  expect(describeCallError(new NoAnswerError('kernel.pause'))).toBe(
    'nixie did not answer, and may have done it. Press again within 2 minutes, and it still happens only once.',
  );
});

test.each([
  [{ kind: 'tap-cancelled' }, 'You closed the passkey sheet, so nothing changed.'],
  [{ kind: 'no-passkey' }, 'This takes a passkey, so nothing changed. Add one first.'],
  [
    { kind: 'tap-refused', why: 'lapsed' },
    'The passkey tap came too late, so nothing changed. Press again.',
  ],
  [
    { kind: 'tap-refused', why: 'no-proof' },
    'The passkey did not pass the check, so nothing changed. Press again.',
  ],
  [
    { kind: 'tap-refused', why: 'wrong-key' },
    'The key of your passkey did not open it, so nothing changed. Press again.',
  ],
  [
    { kind: 'lock-closed', why: 'no-copy' },
    'This passkey opens no locked secret yet. Open Locked secrets to give it a copy of the key.',
  ],
  [
    { kind: 'lock-closed', why: 'no-key' },
    'This passkey can’t open locked secrets in this browser. Use another passkey.',
  ],
  [
    { kind: 'lock-closed', why: 'bad-copy' },
    'What nixie holds for this passkey did not open. Use another passkey or the recovery code.',
  ],
  [
    { kind: 'needs-tap', level: 'recent', hasPasskey: true },
    'This takes your passkey, so nothing changed. Press again to use it.',
  ],
] as const)('it says why no tap allowed a press that ended %j', (end, sentence) => {
  expect(describeCallError(new TapEndError('rules.change', end))).toBe(sentence);
});
