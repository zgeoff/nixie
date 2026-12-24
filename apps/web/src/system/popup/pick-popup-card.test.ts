import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildDismissKey, pickPopupCard } from './pick-popup-card.ts';

function setupTest() {
  const place = {
    part: 'always',
    origin: 'always',
    place: 0,
    areNamesSettled: true,
    isRedrawAwaited: false,
  } as const;

  const older = {
    ...place,
    question: buildMockQuestion({ id: 'older', raisedAtMs: 1 }),
    outcome: null,
  };

  const newer = {
    ...place,
    question: buildMockQuestion({ id: 'newer', raisedAtMs: 2 }),
    outcome: null,
  };

  return { older, newer, place };
}

test('it shows the newest card that waits, and counts the others', () => {
  const ctx = setupTest();

  const picked = pickPopupCard({
    cards: [ctx.older, ctx.newer],
    frontID: null,
    dismissed: new Set(),
    busyIDs: new Set(),
    nowMs: 10,
  });

  expect(picked).toStrictEqual({ front: ctx.newer, othersCount: 1 });
});

test('it keeps the card in front when a newer one comes', () => {
  const ctx = setupTest();

  const picked = pickPopupCard({
    cards: [ctx.older, ctx.newer],
    frontID: 'older',
    dismissed: new Set(),
    busyIDs: new Set(),
    nowMs: 10,
  });

  expect(picked).toStrictEqual({ front: ctx.older, othersCount: 1 });
});

test('it keeps the card you answered here until you go on, and drops one answered elsewhere unless your answer is on its way', () => {
  const ctx = setupTest();

  const answered = {
    ...ctx.older,
    outcome: {
      kind: 'answered' as const,
      choice: 'reject' as const,
      answer: { kind: 'unknown' as const, questionID: 'older' },
    },
  };

  const gone = { ...ctx.older, outcome: { kind: 'gone' as const } };

  const state = {
    frontID: 'older',
    dismissed: new Set<string>(),
    busyIDs: new Set<string>(),
    nowMs: 10,
  };

  expect([
    pickPopupCard({ ...state, cards: [answered, ctx.newer] }),
    pickPopupCard({ ...state, cards: [gone, ctx.newer] }),
    pickPopupCard({ ...state, cards: [gone, ctx.newer], busyIDs: new Set(['older']) }),
  ]).toStrictEqual([
    { front: answered, othersCount: 1 },
    { front: ctx.newer, othersCount: 0 },
    { front: gone, othersCount: 1 },
  ]);
});

test('it leaves out a card you dismissed or put off, and shows that one again once it returns', () => {
  const ctx = setupTest();
  const question = buildMockQuestion({ id: 'later', laterUntilMs: 50 });
  const later = { ...ctx.place, question, outcome: null };

  const dismissed = new Set([
    buildDismissKey(ctx.older.question),
    buildDismissKey({ id: 'later', laterUntilMs: null }),
  ]);

  const cards = [ctx.older, later];

  expect([
    pickPopupCard({ cards, dismissed, busyIDs: new Set(), frontID: null, nowMs: 49 }),
    pickPopupCard({ cards, dismissed, busyIDs: new Set(), frontID: null, nowMs: 50 }),
  ]).toStrictEqual([
    { front: null, othersCount: 0 },
    { front: later, othersCount: 0 },
  ]);
});
