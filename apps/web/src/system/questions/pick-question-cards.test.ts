import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { pickQuestionCards } from './pick-question-cards.ts';

test('it shows every open question as waiting when the page answered none', () => {
  const question = buildMockQuestion();

  expect(pickQuestionCards([question], [])).toStrictEqual([{ question, outcome: null }]);
});

test('it keeps the card of a question this page answered after it leaves the list', () => {
  const question = buildMockQuestion();

  const answer = {
    kind: 'answered',
    result: { kind: 'done', actionID: 'action-1', value: {} },
  } as const;

  expect(
    pickQuestionCards([], [{ question, answer: { kind: 'answered', answer, choice: 'approve' } }]),
  ).toStrictEqual([{ question, outcome: { kind: 'answered', answer, choice: 'approve' } }]);
});

test('it keeps the card of a question answered elsewhere with what nixie said', () => {
  const question = buildMockQuestion();

  const answer = {
    kind: 'closed',
    state: {
      kind: 'answered',
      byActorID: 'actor-owner',
      choice: 'reject',
      atMs: 1_800_000_000_500,
      presence: null,
    },
    result: { kind: 'rejected', actionID: 'action-1', byActorID: 'actor-owner' },
  } as const;

  expect(
    pickQuestionCards([], [{ question, answer: { kind: 'answered', answer, choice: 'approve' } }]),
  ).toStrictEqual([{ question, outcome: { kind: 'answered', answer, choice: 'approve' } }]);
});

test('it leaves a question answerable while it is still open after a failed answer', () => {
  const question = buildMockQuestion();

  expect(pickQuestionCards([question], [{ question, answer: { kind: 'failed' } }])).toStrictEqual([
    { question, outcome: null },
  ]);
});

test('it leaves a question answerable while it is still open after a stale answer', () => {
  const question = buildMockQuestion();

  const answer = {
    kind: 'stale',
    current: { sentence: 'Water the bean bed', fields: [] },
  } as const;

  expect(
    pickQuestionCards(
      [question],
      [{ question, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([{ question, outcome: null }]);
});

test('it leaves a question answerable while it is still open after an answer that ran nothing', () => {
  const question = buildMockQuestion();
  const answer = { kind: 'not-run', result: { kind: 'stopped', hasBegun: false } } as const;

  expect(
    pickQuestionCards(
      [question],
      [{ question, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([{ question, outcome: null }]);
});

test('it leaves a question answerable while it is still open after nixie refused the answer', () => {
  const question = buildMockQuestion();

  const answer = {
    kind: 'invalid-edit',
    issues: [
      {
        path: ['laterUntilMs'],
        message: "the time to ask again must come before the action's deadline",
      },
    ],
  } as const;

  expect(
    pickQuestionCards(
      [question],
      [{ question, answer: { kind: 'answered', answer, choice: 'later' } }],
    ),
  ).toStrictEqual([{ question, outcome: null }]);
});

test('it ends the card of a question still open after an approval that stopped once it may have begun', () => {
  const question = buildMockQuestion();
  const answer = { kind: 'not-run', result: { kind: 'stopped', hasBegun: true } } as const;

  expect(
    pickQuestionCards(
      [question],
      [{ question, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([{ question, outcome: { kind: 'answered', answer, choice: 'approve' } }]);
});

test('it marks the outcome unknown when a question leaves the list after a failed answer', () => {
  const question = buildMockQuestion();

  expect(pickQuestionCards([], [{ question, answer: { kind: 'failed' } }])).toStrictEqual([
    { question, outcome: { kind: 'unknown' } },
  ]);
});

test('it takes the latest answer when the owner retried a failed one', () => {
  const question = buildMockQuestion();

  const answer = {
    kind: 'answered',
    result: { kind: 'rejected', actionID: 'action-1', byActorID: 'actor-owner' },
  } as const;

  expect(
    pickQuestionCards(
      [],
      [
        { question, answer: { kind: 'failed' } },
        { question, answer: { kind: 'answered', answer, choice: 'approve' } },
      ],
    ),
  ).toStrictEqual([{ question, outcome: { kind: 'answered', answer, choice: 'approve' } }]);
});
