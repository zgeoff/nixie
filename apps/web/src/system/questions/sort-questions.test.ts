import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { hideBrowserMethod } from '../test-utils/hide-browser-method.ts';
import { sortQuestions } from './sort-questions.ts';

function setupTest() {
  const routine = {
    kind: 'ruling',
    reason: { text: 'asks', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  return { routine };
}

test('it lists what always asks, then routine questions by task, then those put off, each oldest first', () => {
  hideBrowserMethod(Array.prototype, 'toSorted');

  const ctx = setupTest();
  const shed = [{ type: 'tasks.task', id: 'shed' }];
  const beds = [{ type: 'tasks.task', id: 'beds' }];

  const sorted = sortQuestions(
    [
      buildMockQuestion({ id: 'later', raisedAtMs: 1, laterUntilMs: 90 }),
      buildMockQuestion({ id: 'shed-1', raisedAtMs: 2, reason: ctx.routine, cause: shed }),
      buildMockQuestion({ id: 'beds-1', raisedAtMs: 3, reason: ctx.routine, cause: beds }),
      buildMockQuestion({ id: 'tap-2', raisedAtMs: 6 }),
      buildMockQuestion({ id: 'shed-2', raisedAtMs: 5, reason: ctx.routine, cause: shed }),
      buildMockQuestion({ id: 'tap-1', raisedAtMs: 4 }),
    ],
    (question) => question.cause[0]?.id ?? '',
    89,
  );

  expect(sorted.map((question) => question.id)).toStrictEqual([
    'tap-1',
    'tap-2',
    'shed-1',
    'shed-2',
    'beds-1',
    'later',
  ]);
});

test('it lists a question among those that wait from the moment it returns', () => {
  const sorted = sortQuestions(
    [
      buildMockQuestion({ id: 'newer', raisedAtMs: 2 }),
      buildMockQuestion({ id: 'back', raisedAtMs: 1, laterUntilMs: 90 }),
    ],
    () => '',
    90,
  );

  expect(sorted.map((question) => question.id)).toStrictEqual(['back', 'newer']);
});
