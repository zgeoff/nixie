import { expect, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import type { ActionID, AnswerResult, QuestionID, SendID } from '../../types.ts';
import { buildSharedAnswerResult } from './build-shared-answer-result.ts';

test('it withholds the value of a private result the answer ran', () => {
  const answer: AnswerResult = {
    kind: 'answered',
    result: {
      kind: 'done',
      actionID: toTagged<ActionID>('a-1'),
      value: { note: 'Dentist at 3' },
      isPrivate: true,
    },
  };

  expect(buildSharedAnswerResult(answer)).toStrictEqual({
    kind: 'answered',
    result: { kind: 'done', actionID: toTagged<ActionID>('a-1'), value: null, isPrivate: true },
  });
});

test('it keeps the value of a result that is not private', () => {
  const answer: AnswerResult = {
    kind: 'answered',
    result: { kind: 'done', actionID: toTagged<ActionID>('a-1'), value: { reminderID: 'r-1' } },
  };

  expect(buildSharedAnswerResult(answer)).toStrictEqual(answer);
});

test("it withholds a private value in a closed question's result", () => {
  const answer: AnswerResult = {
    kind: 'closed',
    state: { kind: 'answered', byActorID: 'owner', choice: 'approve', atMs: 5, presence: null },
    result: {
      kind: 'sending',
      actionID: toTagged<ActionID>('a-1'),
      sendID: toTagged<SendID>('s-1'),
      value: { draft: 'Hello' },
      isPrivate: true,
    },
  };

  expect(buildSharedAnswerResult(answer)).toStrictEqual({
    ...answer,
    result: {
      kind: 'sending',
      actionID: toTagged<ActionID>('a-1'),
      sendID: toTagged<SendID>('s-1'),
      value: null,
      isPrivate: true,
    },
  });
});

test('it withholds a private value from an approval that did not run', () => {
  const answer: AnswerResult = {
    kind: 'not-run',
    result: { kind: 'done', actionID: toTagged<ActionID>('a-1'), value: 'secret', isPrivate: true },
  };

  expect(buildSharedAnswerResult(answer)).toStrictEqual({
    kind: 'not-run',
    result: { kind: 'done', actionID: toTagged<ActionID>('a-1'), value: null, isPrivate: true },
  });
});

test('it passes an unknown question through', () => {
  const answer: AnswerResult = { kind: 'unknown', questionID: toTagged<QuestionID>('q-1') };

  expect(buildSharedAnswerResult(answer)).toStrictEqual(answer);
});
