import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { pickQuestionCards } from './pick-question-cards.ts';

test('it shows every open question as waiting when the page answered none', () => {
  const question = buildMockQuestion();

  expect(pickQuestionCards([question], [], [])).toStrictEqual([{ question, outcome: null }]);
});

test('it keeps the card of a question this page answered after it leaves the list', () => {
  const question = buildMockQuestion();

  const answer = {
    kind: 'answered',
    result: { kind: 'done', actionID: 'action-1', value: {} },
  } as const;

  expect(
    pickQuestionCards(
      [],
      [question],
      [{ question, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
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
      answeredFrom: null,
    },
    result: { kind: 'rejected', actionID: 'action-1', byActorID: 'actor-owner' },
  } as const;

  expect(
    pickQuestionCards(
      [],
      [question],
      [{ question, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([{ question, outcome: { kind: 'answered', answer, choice: 'approve' } }]);
});

test('it keeps a held approval as held while its question is still open', () => {
  const question = buildMockQuestion();
  const answer = { kind: 'held', by: [] } as const;

  expect(
    pickQuestionCards(
      [question],
      [question],
      [{ question, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([{ question, outcome: { kind: 'answered', answer, choice: 'approve' } }]);
});

test('it asks again when the drawing whose approval nixie held has changed', () => {
  const approved = buildMockQuestion();

  const redrawn = buildMockQuestion({
    description: {
      kind: 'drawn',
      value: { sentence: 'Water every bed', fields: [] },
      version: 'version-2',
    },
  });

  const answer = { kind: 'held', by: [] } as const;

  expect(
    pickQuestionCards(
      [redrawn],
      [approved],
      [{ question: approved, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([{ question: redrawn, outcome: null }]);
});

test('it asks again when nixie dropped the approval it held of a card that reads the same', () => {
  const approved = buildMockQuestion({ expiry: { atMs: 1_800_000_600_000, source: 'policy' } });
  const reopened = buildMockQuestion({ expiry: { atMs: 1_800_000_900_000, source: 'policy' } });
  const answer = { kind: 'held', by: [] } as const;

  expect(
    pickQuestionCards(
      [reopened],
      [approved],
      [{ question: approved, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([{ question: reopened, outcome: null }]);
});

test('it takes the new time to answer of a question that asks again, once nixie starts it', () => {
  const approved = buildMockQuestion();

  const description = {
    kind: 'drawn',
    value: { sentence: 'Water every bed', fields: [] },
    version: 'version-2',
  } as const;

  const redrawn = buildMockQuestion({ description });

  const renewed = buildMockQuestion({
    description,
    expiry: { atMs: 1_800_000_900_000, source: 'policy' },
  });

  const answer = { kind: 'held', by: [] } as const;

  expect(
    pickQuestionCards(
      [renewed],
      [redrawn],
      [{ question: approved, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([{ question: renewed, outcome: null }]);
});

test('it keeps the drawing a question asks again with when nixie draws it once more', () => {
  const value = { sentence: 'Water a bed', fields: [] };

  const approved = buildMockQuestion({
    description: { kind: 'drawn', value, version: 'version-1' },
  });

  const shown = buildMockQuestion({ description: { kind: 'drawn', value, version: 'version-2' } });

  const redrawn = buildMockQuestion({
    description: { kind: 'drawn', value, version: 'version-3' },
  });

  const answer = { kind: 'held', by: [] } as const;

  expect(
    pickQuestionCards(
      [redrawn],
      [shown],
      [{ question: approved, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([{ question: shown, outcome: null }]);
});

test('it says a held approval was released once its question leaves the list', () => {
  const question = buildMockQuestion();
  const answer = { kind: 'held', by: [] } as const;

  expect(
    pickQuestionCards(
      [],
      [question],
      [{ question, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([{ question, outcome: { kind: 'released', choice: 'approve' } }]);
});

test('it leaves a question answerable while it is still open after a failed answer', () => {
  const question = buildMockQuestion();

  expect(
    pickQuestionCards([question], [question], [{ question, answer: { kind: 'failed' } }]),
  ).toStrictEqual([{ question, outcome: null }]);
});

test('it says a new drawing is due after a stale answer, while the list still holds the refused one', () => {
  const question = buildMockQuestion();

  const answer = {
    kind: 'stale',
    current: { sentence: 'Water the bean bed', fields: [] },
  } as const;

  expect(
    pickQuestionCards(
      [question],
      [question],
      [{ question, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([{ question, outcome: null, isRedrawDue: true }]);
});

test('it leaves a question answerable while it is still open after an answer that ran nothing', () => {
  const question = buildMockQuestion();
  const answer = { kind: 'not-run', result: { kind: 'stopped', hasBegun: false } } as const;

  expect(
    pickQuestionCards(
      [question],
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
      [question],
      [{ question, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([{ question, outcome: { kind: 'answered', answer, choice: 'approve' } }]);
});

test('it marks the outcome unknown when a question leaves the list after a failed answer', () => {
  const question = buildMockQuestion();

  expect(
    pickQuestionCards([], [question], [{ question, answer: { kind: 'failed' } }]),
  ).toStrictEqual([{ question, outcome: { kind: 'unknown' } }]);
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
      [question],
      [
        { question, answer: { kind: 'failed' } },
        { question, answer: { kind: 'answered', answer, choice: 'approve' } },
      ],
    ),
  ).toStrictEqual([{ question, outcome: { kind: 'answered', answer, choice: 'approve' } }]);
});

test('it keeps the order of the cards when the page answered the first one', () => {
  const first = buildMockQuestion({ id: 'question-1' });
  const second = buildMockQuestion({ id: 'question-2' });

  const answer = {
    kind: 'answered',
    result: { kind: 'done', actionID: 'action-1', value: {} },
  } as const;

  expect(
    pickQuestionCards(
      [second],
      [first, second],
      [{ question: first, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([
    { question: first, outcome: { kind: 'answered', answer, choice: 'approve' } },
    { question: second, outcome: null },
  ]);
});

test('it keeps the card of a question that left the list with no answer here, in its place', () => {
  const first = buildMockQuestion({ id: 'question-1' });
  const second = buildMockQuestion({ id: 'question-2' });

  expect(pickQuestionCards([second], [first, second], [])).toStrictEqual([
    { question: first, outcome: { kind: 'gone' } },
    { question: second, outcome: null },
  ]);
});

test('it says a question is gone when it leaves the list after an answer here that was stale', () => {
  const question = buildMockQuestion();

  const answer = {
    kind: 'stale',
    current: { sentence: 'Water the bean bed', fields: [] },
  } as const;

  expect(
    pickQuestionCards(
      [],
      [question],
      [{ question, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([{ question, outcome: { kind: 'gone' } }]);
});

test('it adds a new question below the cards already shown, wherever the list has it', () => {
  const added = buildMockQuestion({ id: 'question-1' });
  const shown = buildMockQuestion({ id: 'question-2' });

  expect(pickQuestionCards([added, shown], [shown], [])).toStrictEqual([
    { question: shown, outcome: null },
    { question: added, outcome: null },
  ]);
});

test('it keeps the drawing the user first saw when nixie draws an open question again', () => {
  const shown = buildMockQuestion();

  const redrawn = buildMockQuestion({
    description: {
      kind: 'drawn',
      value: { sentence: 'Water every bed', fields: [] },
      version: 'version-2',
    },
  });

  expect(pickQuestionCards([redrawn], [shown], [])).toStrictEqual([
    { question: shown, outcome: null },
  ]);
});

test('it takes the new drawing once nixie refuses the one on the card as stale', () => {
  const shown = buildMockQuestion();

  const redrawn = buildMockQuestion({
    description: {
      kind: 'drawn',
      value: { sentence: 'Water every bed', fields: [] },
      version: 'version-2',
    },
  });

  const answer = { kind: 'stale', current: { sentence: 'Water every bed', fields: [] } } as const;

  expect(
    pickQuestionCards(
      [redrawn],
      [shown],
      [{ question: shown, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([{ question: redrawn, outcome: null }]);
});

test('it keeps the drawing it took after a stale answer when nixie draws the question once more', () => {
  const refused = buildMockQuestion();

  const shown = buildMockQuestion({
    description: {
      kind: 'drawn',
      value: { sentence: 'Water every bed', fields: [] },
      version: 'version-2',
    },
  });

  const redrawn = buildMockQuestion({
    description: {
      kind: 'drawn',
      value: { sentence: 'Water the bean bed', fields: [] },
      version: 'version-3',
    },
  });

  const answer = { kind: 'stale', current: { sentence: 'Water every bed', fields: [] } } as const;

  expect(
    pickQuestionCards(
      [redrawn],
      [shown],
      [{ question: refused, answer: { kind: 'answered', answer, choice: 'approve' } }],
    ),
  ).toStrictEqual([{ question: shown, outcome: null }]);
});

test('it opens a card again in its place, as the user last saw it, when its question comes back', () => {
  const first = buildMockQuestion({ id: 'question-1' });
  const second = buildMockQuestion({ id: 'question-2' });
  const back = buildMockQuestion({ id: 'question-1', laterUntilMs: 1_800_000_600_000 });

  expect(pickQuestionCards([second, back], [first, second], [])).toStrictEqual([
    { question: first, outcome: null },
    { question: second, outcome: null },
  ]);
});
