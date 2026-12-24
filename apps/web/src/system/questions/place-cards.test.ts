import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { placeCards } from './place-cards.ts';

test('it puts each card in its part when the page opens', () => {
  const routine = {
    kind: 'ruling' as const,
    reason: { text: '', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  };

  const unknown = {
    kind: 'unknown-send' as const,
    sendID: 'send-1',
    attempts: 1,
    why: 'no-retry' as const,
    probes: [],
  };

  const placed = placeCards(
    [
      { question: buildMockQuestion({ id: 'sent', reason: unknown }), outcome: null },
      { question: buildMockQuestion({ id: 'asks' }), outcome: null },
      { question: buildMockQuestion({ id: 'routine', reason: routine }), outcome: null },
      { question: buildMockQuestion({ id: 'off', laterUntilMs: 2000 }), outcome: null },
    ],
    new Map(),
    new Set(),
    1000,
  );

  expect([...placed]).toStrictEqual([
    ['sent', 'unknown'],
    ['asks', 'always'],
    ['routine', 'routine'],
    ['off', 'later'],
  ]);
});

test('it puts a card that comes later after the others, and keeps the part of each card it showed', () => {
  const placed = placeCards(
    [
      { question: buildMockQuestion({ id: 'first', laterUntilMs: 5000 }), outcome: null },
      { question: buildMockQuestion({ id: 'second' }), outcome: null },
    ],
    new Map([['first', 'always']]),
    new Set(),
    1000,
  );

  expect([...placed]).toStrictEqual([
    ['first', 'always'],
    ['second', 'new'],
  ]);
});

test.each([
  ['moves a card that returns after the others', 2000, [], 'back'],
  ['leaves a card you put off where it is until its time', 1999, [], 'later'],
  ['leaves a card that you write on where it is', 2000, ['off'], 'later'],
] as const)('it %s', (_name, nowMs, busyIDs, part) => {
  const placed = placeCards(
    [{ question: buildMockQuestion({ id: 'off', laterUntilMs: 2000 }), outcome: null }],
    new Map([['off', 'later']]),
    new Set(busyIDs),
    nowMs,
  );

  expect([...placed]).toStrictEqual([['off', part]]);
});

test('it keeps the cards that came or came back in the order they came', () => {
  const cards = ['off', 'came', 'asks'].map((id) => ({
    question: buildMockQuestion({ id, laterUntilMs: id === 'off' ? 2000 : null }),
    outcome: null,
  }));

  const earlier = placeCards(
    cards,
    new Map([
      ['off', 'later'],
      ['asks', 'always'],
    ]),
    new Set(),
    1000,
  );

  const placed = placeCards(cards, earlier, new Set(), 2000);

  expect([...placed]).toStrictEqual([
    ['asks', 'always'],
    ['came', 'new'],
    ['off', 'back'],
  ]);
});
