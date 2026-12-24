import { expect, test } from 'bun:test';
import { pickTimerCompletion } from './pick-timer-completion.ts';

test('it marks the timer fired with this attempt when the handler is done', () => {
  const completion = pickTimerCompletion({
    delivered: { key: 'garden/1', setEventID: 'set-a', attempts: 2, copies: [] },
    after: { setEventID: 'set-a', state: 'pending' },
    outcome: { kind: 'returned', value: { kind: 'done' } },
    passed: null,
    nowMs: 1000,
  });

  expect(completion).toStrictEqual({
    kind: 'timers.fired',
    clear: { passed: null },
    subject: { type: 'timers.timer', id: 'garden/1' },
    references: [],
    payload: { key: 'garden/1', setEventID: 'set-a', attempt: 3 },
  });
});

test('it defers the timer past the backoff when the handler asks to retry', () => {
  const completion = pickTimerCompletion({
    delivered: { key: 'garden/1', setEventID: 'set-a', attempts: 2, copies: [] },
    after: { setEventID: 'set-a', state: 'pending' },
    outcome: { kind: 'returned', value: { kind: 'retry', reason: 'the bed is frozen' } },
    passed: null,
    nowMs: 1000,
  });

  expect(completion).toStrictEqual({
    kind: 'timers.deferred',
    subject: { type: 'timers.timer', id: 'garden/1' },
    references: [],
    payload: {
      key: 'garden/1',
      setEventID: 'set-a',
      attempt: 3,
      reason: 'the bed is frozen',
      retryAtMs: 241_000,
    },
  });
});

test('it records a failure past the backoff when the handler throws', () => {
  const completion = pickTimerCompletion({
    delivered: { key: 'garden/1', setEventID: 'set-a', attempts: 2, copies: [] },
    after: { setEventID: 'set-a', state: 'pending' },
    outcome: { kind: 'threw', error: 'Error: hose burst' },
    passed: null,
    nowMs: 1000,
  });

  expect(completion).toStrictEqual({
    kind: 'timers.failed',
    subject: { type: 'timers.timer', id: 'garden/1' },
    references: [],
    payload: {
      key: 'garden/1',
      setEventID: 'set-a',
      attempt: 3,
      error: 'Error: hose burst',
      retryAtMs: 241_000,
    },
  });
});

test.each([
  ['cancelled or erased the timer', undefined],
  ['replaced the timer', { setEventID: 'set-b', state: 'pending' as const }],
])('it appends nothing when the handler %s', (_case, after) => {
  const completion = pickTimerCompletion({
    delivered: { key: 'garden/1', setEventID: 'set-a', attempts: 2, copies: [] },
    after,
    outcome: { kind: 'returned', value: { kind: 'done' } },
    passed: null,
    nowMs: 1000,
  });

  expect(completion).toBeNull();
});

test('it names the subject the timer serves as a copy on the event that ends the try', () => {
  const end = pickTimerCompletion({
    delivered: {
      key: 'garden/1',
      setEventID: 'set-a',
      attempts: 0,
      copies: [{ type: 'garden.bed', id: 'b1' }],
    },
    after: { setEventID: 'set-a', state: 'pending' },
    outcome: { kind: 'returned', value: { kind: 'done' } },
    passed: null,
    nowMs: 1_800_000_000_000,
  });

  expect(end?.references).toStrictEqual([
    { role: 'copies', target: { type: 'garden.bed', id: 'b1' } },
  ]);
});
