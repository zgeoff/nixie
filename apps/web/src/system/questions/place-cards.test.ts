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
    { placed: new Map(), isOpening: true, busyIDs: new Set(), nowMs: 1000 },
  );

  expect([...placed]).toStrictEqual([
    ['sent', { part: 'unknown', origin: 'unknown', isAway: false }],
    ['asks', { part: 'always', origin: 'always', isAway: false }],
    ['routine', { part: 'routine', origin: 'routine', isAway: false }],
    ['off', { part: 'later', origin: 'later', isAway: true }],
  ]);
});

test('it puts a card that comes later after the others, and keeps the part of each card it showed', () => {
  const placed = placeCards(
    [
      { question: buildMockQuestion({ id: 'first', laterUntilMs: 5000 }), outcome: null },
      { question: buildMockQuestion({ id: 'second' }), outcome: null },
    ],
    {
      placed: new Map([['first', { part: 'always', origin: 'always', isAway: false }]]),
      isOpening: false,
      busyIDs: new Set(),
      nowMs: 1000,
    },
  );

  expect([...placed]).toStrictEqual([
    ['first', { part: 'always', origin: 'always', isAway: true }],
    ['second', { part: 'new', origin: 'new', isAway: false }],
  ]);
});

test('it takes the first card of a page that opened with none as new', () => {
  const placed = placeCards([{ question: buildMockQuestion({ id: 'first' }), outcome: null }], {
    placed: new Map(),
    isOpening: false,
    busyIDs: new Set(),
    nowMs: 1000,
  });

  expect(placed.get('first')?.part).toBe('new');
});

test.each([
  ['moves a card that returns after the others', 'later', 2000, [], 'back'],
  ['moves a card that you put off while you looked', 'routine', 2000, [], 'back'],
  ['leaves a card you put off where it is until its time', 'later', 1999, [], 'later'],
  ['leaves a card that you write on where it is', 'later', 2000, ['off'], 'later'],
  ['leaves a new card that returns among the new ones', 'new', 2000, [], 'new'],
] as const)('it %s', (...[, origin, nowMs, busyIDs, part]) => {
  const placed = placeCards(
    [{ question: buildMockQuestion({ id: 'off', laterUntilMs: 2000 }), outcome: null }],
    {
      placed: new Map([['off', { part: origin, origin, isAway: true }]]),
      isOpening: false,
      busyIDs: new Set(busyIDs),
      nowMs,
    },
  );

  expect({ part: placed.get('off')?.part, origin: placed.get('off')?.origin }).toStrictEqual({
    part,
    origin,
  });
});

test('it keeps the cards that came or came back in the order they came', () => {
  const cards = ['off', 'came', 'asks'].map((id) => ({
    question: buildMockQuestion({ id, laterUntilMs: id === 'off' ? 2000 : null }),
    outcome: null,
  }));

  const state = { isOpening: false, busyIDs: new Set<string>() };

  const earlier = placeCards(cards, {
    ...state,
    placed: new Map([
      ['off', { part: 'later', origin: 'later', isAway: true }],
      ['asks', { part: 'always', origin: 'always', isAway: false }],
    ]),
    nowMs: 1000,
  });

  const placed = placeCards(cards, { ...state, placed: earlier, nowMs: 2000 });

  expect([...placed].map(([id, place]) => [id, place.part])).toStrictEqual([
    ['asks', 'always'],
    ['came', 'new'],
    ['off', 'back'],
  ]);
});
