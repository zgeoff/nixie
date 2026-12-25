import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { pickCardParts } from './pick-card-parts.ts';

test('it puts each card in the part its question belongs to now', () => {
  const asks = buildMockQuestion({ id: 'asks' });
  const off = buildMockQuestion({ id: 'off', laterUntilMs: 1_800_000_600_000 });

  const sent = buildMockQuestion({
    id: 'sent',
    reason: { kind: 'unknown-send', sendID: 'send-1', attempts: 1, why: 'no-retry', probes: [] },
  });

  const routine = buildMockQuestion({
    id: 'routine',
    reason: {
      kind: 'ruling',
      reason: { text: '', credits: [], detail: { answerTakes: 'none' } },
      sendID: null,
    },
  });

  const open = [asks, off, sent, routine];

  const parts = pickCardParts(
    open.map((question) => ({ question, outcome: null })),
    { open, held: new Map(), busyIDs: new Set(), nowMs: 1_800_000_000_000 },
  );

  expect([...parts]).toStrictEqual([
    ['asks', 'always'],
    ['off', 'later'],
    ['sent', 'unknown'],
    ['routine', 'routine'],
  ]);
});

test('it keeps a card whose question left the list in the part it stood in', () => {
  const question = buildMockQuestion({ laterUntilMs: 1_800_000_600_000 });

  const parts = pickCardParts([{ question, outcome: { kind: 'gone' } }], {
    open: [],
    held: new Map([[question.id, 'always']]),
    busyIDs: new Set(),
    nowMs: 1_800_000_000_000,
  });

  expect([...parts]).toStrictEqual([[question.id, 'always']]);
});

test('it moves a card you put off here to the ones put off', () => {
  const question = buildMockQuestion();

  const answer = {
    kind: 'answered',
    result: { kind: 'asked', actionID: 'action-1', questionID: question.id, shortID: 'q1' },
  } as const;

  const parts = pickCardParts(
    [{ question, outcome: { kind: 'answered', answer, choice: 'later' } }],
    {
      open: [{ ...question, laterUntilMs: 1_800_000_600_000 }],
      held: new Map([[question.id, 'always']]),
      busyIDs: new Set(),
      nowMs: 1_800_000_000_000,
    },
  );

  expect([...parts]).toStrictEqual([[question.id, 'later']]);
});

test('it leaves a card you write on in its part until you stop', () => {
  const question = buildMockQuestion({ laterUntilMs: 1_800_000_600_000 });
  const cards = [{ question, outcome: null }];

  // its time to come back has passed
  const state = {
    open: [question],
    held: new Map([[question.id, 'later']] as const),
    nowMs: 1_800_000_600_000,
  };

  expect({
    writing: [...pickCardParts(cards, { ...state, busyIDs: new Set([question.id]) })],
    done: [...pickCardParts(cards, { ...state, busyIDs: new Set() })],
  }).toStrictEqual({
    writing: [[question.id, 'later']],
    done: [[question.id, 'always']],
  });
});
