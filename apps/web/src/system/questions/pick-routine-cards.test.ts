import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { pickRoutineCards } from './pick-routine-cards.ts';

function setupTest() {
  const reason = {
    kind: 'ruling',
    reason: { text: 'asks', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  return { routine: buildMockQuestion({ reason }) };
}

test('it picks a routine question that waits', () => {
  const ctx = setupTest();
  const picked = pickRoutineCards([{ question: ctx.routine, outcome: null }], new Set(), 0);

  expect(picked).toStrictEqual([ctx.routine]);
});

test('it leaves out a question that takes a tap, one put off, one answered and one with no drawing', () => {
  const ctx = setupTest();

  const picked = pickRoutineCards(
    [
      { question: buildMockQuestion(), outcome: null },
      { question: { ...ctx.routine, laterUntilMs: 5 }, outcome: null },
      { question: ctx.routine, outcome: { kind: 'gone' } },
      { question: ctx.routine, outcome: null, isRedrawDue: true },
      { question: { ...ctx.routine, description: { kind: 'failed' } }, outcome: null },
    ],
    new Set(),
    4,
  );

  expect(picked).toStrictEqual([]);
});

test('it leaves out a question whose card you are writing on', () => {
  const ctx = setupTest();

  const picked = pickRoutineCards(
    [{ question: ctx.routine, outcome: null }],
    new Set([ctx.routine.id]),
    0,
  );

  expect(picked).toStrictEqual([]);
});

test('it picks a routine question that you put off once its time comes', () => {
  const ctx = setupTest();
  const back = { ...ctx.routine, laterUntilMs: 5 };

  expect(pickRoutineCards([{ question: back, outcome: null }], new Set(), 5)).toStrictEqual([back]);
});
