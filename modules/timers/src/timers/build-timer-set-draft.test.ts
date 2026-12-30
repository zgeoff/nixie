import { expect, test } from 'bun:test';
import { buildTimerSetDraft } from './build-timer-set-draft.ts';

test('it builds a set event about the timer key that carries the topic, due time and payload', () => {
  const draft = buildTimerSetDraft({
    key: 'garden/7f1c',
    topic: 'garden',
    dueAtMs: 1_800_000_000_000,
    payload: { bedID: '7f1c' },
  });

  expect(draft).toStrictEqual({
    kind: 'timers.set',
    subject: { type: 'timers.timer', id: 'garden/7f1c' },
    references: [],
    payload: {
      key: 'garden/7f1c',
      topic: 'garden',
      dueAtMs: 1_800_000_000_000,
      payload: { bedID: '7f1c' },
    },
  });
});

test('it names the subject the timer serves as a copy', () => {
  const draft = buildTimerSetDraft({
    key: 'garden/7f1c',
    topic: 'garden',
    dueAtMs: 1_800_000_000_000,
    payload: {},
    subjects: [{ type: 'garden.bed', id: '7f1c' }],
  });

  expect(draft.references).toStrictEqual([
    { role: 'serves', target: { type: 'garden.bed', id: '7f1c' } },
  ]);
});

test.each([
  {
    case: 'a fractional due time',
    key: 'garden/1',
    topic: 'garden',
    dueAtMs: 1.5,
    message: /dueAtMs/u,
  },
  {
    case: 'a due time past the safe range',
    key: 'garden/1',
    topic: 'garden',
    dueAtMs: 2 ** 60,
    message: /dueAtMs/u,
  },
])('it throws for $case', (row) => {
  const draft = { key: row.key, topic: row.topic, dueAtMs: row.dueAtMs, payload: {} };

  expect(() => buildTimerSetDraft(draft)).toThrowWithMessage(RangeError, row.message);
});
