import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import type { ReminderEvent } from '../types.ts';
import { parseReminderEvent } from './parse-reminder-event.ts';

test.each<ReminderEvent>([
  {
    kind: 'reminders.set',
    payload: {
      reminderID: 'r-1',
      occurrenceID: 'o-1',
      ownerID: 'a-1',
      text: 'Stretch',
      dueAtMs: 9,
    },
  },
  { kind: 'reminders.rescheduled', payload: { occurrenceID: 'o-1', dueAtMs: 9 } },
  { kind: 'reminders.delivered', payload: { occurrenceID: 'o-1', receipt: 'm-1' } },
  { kind: 'reminders.delivered', payload: { occurrenceID: 'o-1', receipt: null } },
  { kind: 'reminders.cancelled', payload: { occurrenceID: 'o-1' } },
])('it reads a well-formed $kind', (event) => {
  expect(parseReminderEvent(event.kind, { ...event.payload })).toStrictEqual(event);
});

test('it drops a field it does not know', () => {
  const event = parseReminderEvent('reminders.cancelled', { occurrenceID: 'o-1', stale: true });

  expect(event).toStrictEqual({ kind: 'reminders.cancelled', payload: { occurrenceID: 'o-1' } });
});

test.each([
  [
    'reminders.set',
    { reminderID: 'r-1', occurrenceID: 'o-1', ownerID: 'a-1', text: ' ', dueAtMs: 9 },
    'text',
  ],
  ['reminders.set', { reminderID: 'r-1', occurrenceID: 'o-1', text: 'x', dueAtMs: 9 }, 'ownerID'],
  ['reminders.rescheduled', { occurrenceID: 'o-1', dueAtMs: 0 }, 'dueAtMs'],
  ['reminders.cancelled', {}, 'occurrenceID'],
  ['reminders.delivered', { occurrenceID: 'o-1' }, 'receipt'],
])('it refuses %s with %o, and names the field', (kind, payload, field) => {
  expect(() => parseReminderEvent(kind, payload)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});

test('it refuses a kind that is no reminders event', () => {
  expect(() => parseReminderEvent('reminders.repeated', { occurrenceID: 'o-1' })).toThrow(
    'reminders.repeated is not a reminders event kind',
  );
});
