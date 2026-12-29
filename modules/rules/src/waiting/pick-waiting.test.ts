import { expect, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import { pickWaiting } from './pick-waiting.ts';
import type { WaitingItem, WaitingQuestions } from './pick-waiting.ts';

type Question = WaitingQuestions[number];

type Expected = readonly [
  item: Pick<WaitingItem, 'sinceMs' | 'level'> | null,
  nextAtMs: number | null,
];

test.each<[string, Partial<Question>, Expected]>([
  ['an alert for a card that takes a tap', {}, [{ sinceMs: 100, level: 'alert' }, null]],
  [
    'a silent item for a routine card',
    { detail: { answerTakes: 'none' } },
    [{ sinceMs: 100, level: 'silent' }, null],
  ],
  [
    'an alert for a card that a send raised',
    { why: 'send', detail: null },
    [{ sinceMs: 100, level: 'alert' }, null],
  ],
  [
    'an urgent item for a send whose outcome is unknown',
    { why: 'unknown-send', detail: null },
    [{ sinceMs: 100, level: 'urgent' }, null],
  ],
  ['no item for a card put off, and its return', { laterUntilMs: 900 }, [null, 900]],
  [
    'an alert since its return for a routine card that was put off',
    { laterUntilMs: 500, detail: { answerTakes: 'none' } },
    [{ sinceMs: 500, level: 'alert' }, null],
  ],
  ['nothing for an operation left out', { operation: 'bell.ring' }, [null, null]],
  [
    'no return for an operation left out',
    { operation: 'bell.ring', laterUntilMs: 900 },
    [null, null],
  ],
])('it gives %s', (_name, overrides, expected) => {
  const question: Question = {
    questionID: toTagged('q-1'),
    shortID: 'qst_1',
    actionID: toTagged('a-1'),
    operation: 'garden.sow',
    actorID: 'assistant',
    cause: [],
    why: 'ruling',
    sentence: 'Sow the beans',
    detail: { answerTakes: 'recent' },
    raisedAtMs: 100,
    seenAtMs: null,
    laterUntilMs: null,
    expiresAtMs: null,
    ...overrides,
  };

  const [item, nextAtMs] = expected;

  expect(
    pickWaiting({ nowMs: 500, questions: [question], leavesOut: ['bell.ring'] }),
  ).toStrictEqual({
    items:
      item === null
        ? []
        : [{ subject: { type: 'kernel.question', id: 'q-1' }, text: 'Sow the beans', ...item }],
    nextAtMs,
  });
});

test('it says that a card needs an answer when its sentence cannot be read', () => {
  const unread: Question = {
    questionID: toTagged('q-1'),
    shortID: 'qst_1',
    actionID: toTagged('a-1'),
    operation: 'garden.sow',
    actorID: 'assistant',
    cause: [],
    why: 'ruling',
    sentence: null,
    detail: null,
    raisedAtMs: 100,
    seenAtMs: null,
    laterUntilMs: null,
    expiresAtMs: null,
  };

  const waiting = pickWaiting({ nowMs: 500, questions: [unread], leavesOut: [] });

  expect(waiting.items.map((item) => item.text)).toStrictEqual(['A card needs your answer.']);
});

test('it gives the return that comes first', () => {
  const putOff: Question = {
    questionID: toTagged('q-1'),
    shortID: 'qst_1',
    actionID: toTagged('a-1'),
    operation: 'garden.sow',
    actorID: 'assistant',
    cause: [],
    why: 'ruling',
    sentence: 'Sow the beans',
    detail: null,
    raisedAtMs: 100,
    seenAtMs: null,
    laterUntilMs: 900,
    expiresAtMs: null,
  };

  const waiting = pickWaiting({
    nowMs: 500,
    questions: [putOff, { ...putOff, laterUntilMs: 700 }],
    leavesOut: [],
  });

  expect(waiting).toStrictEqual({ items: [], nextAtMs: 700 });
});
