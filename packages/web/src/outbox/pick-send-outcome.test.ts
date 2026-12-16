import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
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

test('it keeps a held send for the owner, with the rule reason', () => {
  expect(
    pickSendOutcome(new ORPCError('HELD', { data: { holdID: 'hold-1', reason: 'quiet hours' } })),
  ).toStrictEqual({
    status: 'refused',
    reason: 'It waits for your approval: quiet hours. Answer it in Approvals.',
    isHeld: true,
  });
});

test('it keeps a denied send for the owner, with the rule reason', () => {
  expect(
    pickSendOutcome(new ORPCError('DENIED', { data: { reason: 'quiet hours' } })),
  ).toStrictEqual({
    status: 'refused',
    reason: 'A rule refuses this: quiet hours.',
    isHeld: false,
  });
});

test('it signs the owner out when nixie refuses the session', () => {
  expect(pickSendOutcome(new ORPCError('UNAUTHORIZED'))).toStrictEqual({ status: 'signed-out' });
});
