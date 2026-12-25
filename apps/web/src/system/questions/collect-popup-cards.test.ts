import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { collectPopupCards } from './collect-popup-cards.ts';

test('it puts the newest card that waits first', () => {
  const older = buildMockQuestion({ id: 'older', raisedAtMs: 1_800_000_000_000 });
  const newer = buildMockQuestion({ id: 'newer', raisedAtMs: 1_800_000_100_000 });

  const cards = collectPopupCards(
    [
      { question: older, outcome: null },
      { question: newer, outcome: null },
    ],
    new Set(),
    1_800_000_200_000,
  );

  expect(cards.map((card) => card.question.id)).toStrictEqual(['newer', 'older']);
});

test('it puts a card that ended after one that waits, however new it is', () => {
  const waiting = buildMockQuestion({ id: 'waiting', raisedAtMs: 1_800_000_000_000 });
  const ended = buildMockQuestion({ id: 'ended', raisedAtMs: 1_800_000_100_000 });

  const cards = collectPopupCards(
    [
      { question: ended, outcome: { kind: 'gone' } },
      { question: waiting, outcome: null },
    ],
    new Set(),
    1_800_000_200_000,
  );

  expect(cards.map((card) => card.question.id)).toStrictEqual(['waiting', 'ended']);
});

test('it leaves out each card you dismissed, whether it waits or ended', () => {
  const waiting = buildMockQuestion({ id: 'waiting' });
  const ended = buildMockQuestion({ id: 'ended' });
  const kept = buildMockQuestion({ id: 'kept' });

  const cards = collectPopupCards(
    [
      { question: waiting, outcome: null },
      { question: ended, outcome: { kind: 'gone' } },
      { question: kept, outcome: null },
    ],
    new Set(['waiting', 'ended']),
    1_800_000_200_000,
  );

  expect(cards.map((card) => card.question.id)).toStrictEqual(['kept']);
});

test('it leaves out a card you put off until its time', () => {
  const question = buildMockQuestion({ laterUntilMs: 1_800_000_600_000 });
  const cards = [{ question, outcome: null }];

  expect({
    before: collectPopupCards(cards, new Set(), 1_800_000_599_999),
    after: collectPopupCards(cards, new Set(), 1_800_000_600_000),
  }).toStrictEqual({ before: [], after: cards });
});
