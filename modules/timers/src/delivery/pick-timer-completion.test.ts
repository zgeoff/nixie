import { expect, test } from 'bun:test';
import { pickTimerCompletion } from './pick-timer-completion.ts';

test('it marks the timer fired with this attempt when the handler returns', () => {
  const completion = pickTimerCompletion({
    delivered: { key: 'garden/1', setEventID: 'set-a', attempts: 2 },
    after: { setEventID: 'set-a', state: 'pending' },
    outcome: { kind: 'done' },
    passed: null,
    nowMs: 1000,
  });

  expect(completion).toStrictEqual({
    kind: 'timers.fired',
    clear: { passed: null },
    subject: { type: 'timers.timer', id: 'garden/1' },
    payload: { key: 'garden/1', setEventID: 'set-a', attempt: 3 },
  });
});

test('it records a failure past the backoff when the handler throws', () => {
  const completion = pickTimerCompletion({
    delivered: { key: 'garden/1', setEventID: 'set-a', attempts: 2 },
    after: { setEventID: 'set-a', state: 'pending' },
    outcome: { kind: 'threw', error: 'Error: hose burst' },
    passed: null,
    nowMs: 1000,
  });

  expect(completion).toStrictEqual({
    kind: 'timers.failed',
    subject: { type: 'timers.timer', id: 'garden/1' },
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
    delivered: { key: 'garden/1', setEventID: 'set-a', attempts: 2 },
    after,
    outcome: { kind: 'done' },
    passed: null,
    nowMs: 1000,
  });

  expect(completion).toBeNull();
});
