import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { pickSendOutcome } from './pick-send-outcome.ts';

test('it retries a send that never reached nixie', () => {
  expect(pickSendOutcome(new TypeError('Failed to fetch'))).toStrictEqual({ status: 'unanswered' });
});

test.each(['STOPPED', 'INTERNAL_SERVER_ERROR', 'TOO_MANY_REQUESTS'])(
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

test('it signs the owner out when nixie refuses the session', () => {
  expect(pickSendOutcome(new ORPCError('UNAUTHORIZED'))).toStrictEqual({ status: 'signed-out' });
});
