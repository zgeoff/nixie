import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { ActionFailureError } from '../act/action-failure-error.ts';
import { SendEndingError } from '../act/send-ending-error.ts';
import { pickSendOutcome } from './pick-send-outcome.ts';

test('it retries a send that never reached nixie', () => {
  expect(pickSendOutcome(new TypeError('Failed to fetch'))).toStrictEqual({ status: 'unanswered' });
});

test.each(['STOPPED', 'INTERNAL_SERVER_ERROR', 'TOO_MANY_REQUESTS', 'SESSION_LOCKED'])(
  'it retries a send that nixie answered with %s',
  (code) => {
    expect(pickSendOutcome(new ORPCError(code))).toStrictEqual({ status: 'unanswered' });
  },
);

test('it keeps a held send for the owner, pointing to Approvals', () => {
  expect(
    pickSendOutcome(
      new ActionFailureError('conversation.post', {
        kind: 'asked',
        actionID: 'a-1',
        questionID: 'q-1',
        shortID: 'q1',
      }),
    ),
  ).toStrictEqual({
    status: 'refused',
    reason: 'It waits for your approval. Answer it in Approvals.',
    isHeld: true,
  });
});

test('it keeps a denied send for the owner, with the rule reason', () => {
  expect(
    pickSendOutcome(
      new ActionFailureError('conversation.post', {
        kind: 'denied',
        actionID: 'a-1',
        reason: { text: 'quiet hours', credits: [] },
      }),
    ),
  ).toStrictEqual({
    status: 'refused',
    reason: 'A rule refuses this: quiet hours.',
    isHeld: false,
  });
});

test('it marks a send that nixie stopped after it began as maybe sent, so nothing posts it twice', () => {
  expect(
    pickSendOutcome(
      new ActionFailureError('conversation.post', { kind: 'stopped', hasBegun: true }),
    ),
  ).toStrictEqual({
    status: 'unknown',
    reason:
      'nixie stopped partway through, so part of it may have run. Check what it did; nixie will not run it again on its own.',
  });
});

test.each([
  [
    'ended unknown',
    new ActionFailureError('conversation.post', {
      kind: 'sent',
      actionID: 'a-1',
      outcome: { kind: 'unknown', attempts: 3 },
    }),
    'Whether it went through is unknown. Check before you try it again.',
  ],
  [
    'is still out',
    new SendEndingError('conversation.post', 'sending'),
    'nixie is still sending it. Activity shows the result when it comes.',
  ],
  [
    'went through with nothing to show',
    new SendEndingError('conversation.post', 'sent'),
    'nixie sent it. It has nothing to show here.',
  ],
  [
    'nixie called off after an attempt that may have gone',
    new ActionFailureError('conversation.post', {
      kind: 'sent',
      actionID: 'a-1',
      outcome: { kind: 'abandoned', by: 'ruling', mayHaveGone: true },
    }),
    'It may have gone through. nixie will not try to send it again.',
  ],
  [
    'failed after an attempt that may have gone',
    new ActionFailureError('conversation.post', {
      kind: 'sent',
      actionID: 'a-1',
      outcome: { kind: 'failed', reason: 'it got no answer', mayHaveGone: true },
    }),
    'It may have gone through, and nixie will not try to send it again: it got no answer. Check before you try it again.',
  ],
])('it marks a send that %s as maybe sent, so nothing posts it twice', (_case, error, reason) => {
  expect(pickSendOutcome(error)).toStrictEqual({ status: 'unknown', reason });
});

test('it keeps a send that nixie called off for the owner, as not sent', () => {
  expect(
    pickSendOutcome(
      new ActionFailureError('conversation.post', {
        kind: 'sent',
        actionID: 'a-1',
        outcome: { kind: 'abandoned', by: 'stop' },
      }),
    ),
  ).toStrictEqual({
    status: 'refused',
    reason: 'It did not go through, and nixie will not try to send it again.',
    isHeld: false,
  });
});

test('it signs the owner out when nixie refuses the session', () => {
  expect(pickSendOutcome(new ORPCError('UNAUTHORIZED'))).toStrictEqual({ status: 'signed-out' });
});

test('it distinguishes a forgotten posting action from a failed post', () => {
  expect(
    pickSendOutcome(
      new ActionFailureError('conversation.post', {
        kind: 'failed',
        actionID: 'a-1',
        reason: 'the record of this action was forgotten',
      }),
    ),
  ).toStrictEqual({ status: 'forgotten' });
});

test.each([
  'the result of this action expired: it is old enough that it was removed, which is no error',
  'the record of this action is missing',
  'the record of this action is damaged',
  'the record of this action is unreadable',
])('it marks a send as maybe sent when nixie says that %s', (reason) => {
  expect(
    pickSendOutcome(
      new ActionFailureError('conversation.post', { kind: 'failed', actionID: 'a-1', reason }),
    ),
  ).toMatchObject({ status: 'unknown' });
});
