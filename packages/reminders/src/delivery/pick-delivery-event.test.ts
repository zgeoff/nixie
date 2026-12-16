import { expect, test } from 'bun:test';
import { pickDeliveryEvent } from './pick-delivery-event.ts';

test('it records an accepted delivery and ends the timer', () => {
  expect(pickDeliveryEvent('o-1', { kind: 'accepted', receipt: 'm-1' }, 2)).toStrictEqual({
    event: {
      kind: 'reminders.delivered',
      payload: { occurrenceID: 'o-1', receipt: 'm-1', attempt: 2 },
    },
    result: { kind: 'done' },
  });
});

test('it records a wait and keeps the timer due', () => {
  expect(pickDeliveryEvent('o-1', { kind: 'wait', reason: 'quiet hours' }, 1)).toStrictEqual({
    event: {
      kind: 'reminders.waiting',
      payload: { occurrenceID: 'o-1', reason: 'quiet hours', attempt: 1 },
    },
    result: { kind: 'retry', reason: 'receiver asked to wait: quiet hours' },
  });
});

test('it records a failure and keeps the timer due, at any attempt', () => {
  expect(pickDeliveryEvent('o-1', { kind: 'threw', error: 'Error: disk full' }, 50)).toStrictEqual({
    event: {
      kind: 'reminders.delivery-failed',
      payload: { occurrenceID: 'o-1', reason: 'Error: disk full', attempt: 50 },
    },
    result: { kind: 'retry', reason: 'receiver failed: Error: disk full' },
  });
});
