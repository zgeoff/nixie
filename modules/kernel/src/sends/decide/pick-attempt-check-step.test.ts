import { expect, test } from 'bun:test';
import { pickAttemptCheckStep } from './pick-attempt-check-step.ts';

test('it attempts a send the policy allows', () => {
  expect(pickAttemptCheckStep('allow', { askedAtMs: null, approvedAtMs: null })).toStrictEqual({
    kind: 'attempt',
  });
});

test('it abandons a send the policy now denies, even after the owner approved it', () => {
  expect(pickAttemptCheckStep('deny', { askedAtMs: 1000, approvedAtMs: 2000 })).toStrictEqual({
    kind: 'abandon',
  });
});

test('it attempts a send the policy asks about when the owner approved the latest question', () => {
  expect(pickAttemptCheckStep('ask', { askedAtMs: 1000, approvedAtMs: 2000 })).toStrictEqual({
    kind: 'attempt',
  });
});

test('it asks about a send no question has covered', () => {
  expect(pickAttemptCheckStep('ask', { askedAtMs: null, approvedAtMs: null })).toStrictEqual({
    kind: 'ask',
  });
});

test('it asks again when a newer question has no approval yet', () => {
  expect(pickAttemptCheckStep('ask', { askedAtMs: 3000, approvedAtMs: 2000 })).toStrictEqual({
    kind: 'ask',
  });
});
