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
    kind: 'scheduling.set',
    subject: { type: 'scheduling.timer', id: 'garden/7f1c' },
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
    copies: { type: 'garden.bed', id: '7f1c' },
  });

  expect(draft.references).toStrictEqual([
    { role: 'copies', target: { type: 'garden.bed', id: '7f1c' } },
  ]);
});

test('it accepts a topic of hyphenated words', () => {
  const draft = buildTimerSetDraft({
    key: 'garden-tools/one',
    topic: 'garden-tools',
    dueAtMs: 1_800_000_000_000,
    payload: {},
  });

  expect(draft.subject).toStrictEqual({ type: 'scheduling.timer', id: 'garden-tools/one' });
});

test.each([
  {
    case: 'a topic with capitals',
    key: 'Garden/1',
    topic: 'Garden',
    dueAtMs: 0,
    message: /topic/u,
  },
  {
    case: 'a topic that ends with a hyphen',
    key: 'garden-/1',
    topic: 'garden-',
    dueAtMs: 0,
    message: /topic/u,
  },
  {
    case: 'a topic with a slash',
    key: 'garden/tools/1',
    topic: 'garden/tools',
    dueAtMs: 0,
    message: /topic/u,
  },
  {
    case: 'a key under another topic',
    key: 'kitchen/1',
    topic: 'garden',
    dueAtMs: 0,
    message: /start the key with "garden\/"/u,
  },
  {
    case: 'a key with no ID after the topic',
    key: 'garden/',
    topic: 'garden',
    dueAtMs: 0,
    message: /add an ID/u,
  },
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
