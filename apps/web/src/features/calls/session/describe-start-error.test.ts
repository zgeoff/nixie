import { expect, test } from 'bun:test';
import { ActionFailureError } from '../../../system/act/action-failure-error.ts';
import { NoAnswerError } from '../../../system/act/no-answer-error.ts';
import { describeStartError } from './describe-start-error.ts';

test.each([
  ['not-connected', 'This nixie has no speech service to call through.'],
  ['no-price', 'Calls have no price set yet, so none can start.'],
  ['call-running', 'A call is already running.'],
  ['ring-over', 'This call is no longer ringing. Another device answered it, or it ended.'],
  ['not-found', 'This call is no longer ringing. Another device answered it, or it ended.'],
])('it words the refusal %s', (kind, text) => {
  const error = new ActionFailureError('calls.start', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind },
  });

  expect(describeStartError(error)).toBe(text);
});

test("it gives nixie's own sentence for a spent allowance, which names when calls start again", () => {
  const error = new ActionFailureError('calls.start', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'no-room' },
    sentence: 'The calls budget is used up until Monday.',
  });

  expect(describeStartError(error)).toBe('The calls budget is used up until Monday.');
});

test('it names the rule that denies a call', () => {
  const error = new ActionFailureError('calls.start', {
    kind: 'denied',
    actionID: 'action-1',
    reason: { text: 'no calls on a Sunday', credits: [] },
  });

  expect(describeStartError(error)).toBe('A rule refuses this: no calls on a Sunday.');
});

test('it asks you to try again when nixie never answered', () => {
  expect(describeStartError(new NoAnswerError('calls.start'))).toBe(
    'The call did not start. Try again.',
  );
});
