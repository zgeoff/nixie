import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { isRoutineQuestion } from './is-routine-question.ts';

test.each([
  { name: 'takes no tap', detail: { answerTakes: 'none' }, expected: true },
  { name: 'takes a recent tap', detail: { answerTakes: 'recent' }, expected: false },
  { name: 'does not say what it takes', detail: undefined, expected: false },
])('it says $expected for a question whose approval $name', (row) => {
  const question = buildMockQuestion({
    reason: {
      kind: 'ruling',
      reason: { text: 'asks', credits: [], detail: row.detail },
      sendID: null,
    },
  });

  expect(isRoutineQuestion(question)).toBe(row.expected);
});

test('it says a question about a send is not routine', () => {
  const question = buildMockQuestion({
    reason: { kind: 'unknown-send', sendID: 'send-1', attempts: 1, why: 'no-retry', probes: [] },
  });

  expect(isRoutineQuestion(question)).toBeFalse();
});
