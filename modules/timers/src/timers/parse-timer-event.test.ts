import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseTimerEvent } from './parse-timer-event.ts';

test.each([
  [
    'timers.set',
    { key: 'garden/a1', topic: 'garden', dueAtMs: 1000, payload: { bedID: 'b-1', depths: [4] } },
  ],
  ['timers.cancelled', { key: 'garden/a1', setEventID: 'e-1' }],
  [
    'timers.deferred',
    { key: 'garden/a1', setEventID: 'e-1', attempt: 1, reason: 'it rains', retryAtMs: 2000 },
  ],
  [
    'timers.failed',
    { key: 'garden/a1', setEventID: 'e-1', attempt: 2, error: 'no hose', retryAtMs: 3000 },
  ],
  ['timers.fired', { key: 'garden/a1', setEventID: 'e-1', attempt: 3 }],
])('it reads %s, and drops a field it does not know', (kind, payload) => {
  const event: unknown = parseTimerEvent(kind, { ...payload, stale: true });

  expect(event).toStrictEqual({ kind, payload });
});

test.each([
  ['timers.set', { key: 'garden/a1', topic: 'garden', dueAtMs: 1.5, payload: {} }, 'dueAtMs'],
  ['timers.set', { key: 'garden/a1', topic: 'garden', dueAtMs: 1000, payload: [] }, 'payload'],
  ['timers.cancelled', { key: 'garden/a1' }, 'setEventID'],
  [
    'timers.deferred',
    { key: 'garden/a1', setEventID: 'e-1', attempt: 1, retryAtMs: 2000 },
    'reason',
  ],
  ['timers.failed', { key: 'garden/a1', setEventID: 'e-1', attempt: 1, error: 'x' }, 'retryAtMs'],
  ['timers.fired', { key: 'garden/a1', setEventID: 'e-1' }, 'attempt'],
  ['timers.fired', null, 'content'],
])('it refuses %s with %o, and names the field', (kind, payload, field) => {
  expect(() => parseTimerEvent(kind, payload)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});

test("it refuses a kind that is no timer's event", () => {
  expect(() => parseTimerEvent('timers.repeat-set', {})).toThrow(
    "timers.repeat-set is not a timer's event kind",
  );
});
