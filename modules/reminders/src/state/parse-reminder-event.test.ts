import { expect, test } from 'bun:test';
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
  {
    kind: 'reminders.waiting',
    payload: { occurrenceID: 'o-1', reason: 'quiet hours', attempt: 1 },
  },
  {
    kind: 'reminders.delivery-failed',
    payload: { occurrenceID: 'o-1', reason: 'Error: x', attempt: 3 },
  },
  { kind: 'reminders.delivered', payload: { occurrenceID: 'o-1', receipt: 'm-1', attempt: 1 } },
  { kind: 'reminders.delivered', payload: { occurrenceID: 'o-1', receipt: null, attempt: 1 } },
  { kind: 'reminders.cancelled', payload: { occurrenceID: 'o-1' } },
])('it accepts a well-formed $kind', (event) => {
  expect(parseReminderEvent(event.kind, { ...event.payload })).toStrictEqual({
    kind: 'valid',
    input: event,
  });
});

test.each([
  [
    'reminders.set',
    { reminderID: 'r-1', occurrenceID: 'o-1', ownerID: 'a-1', text: '', dueAtMs: 9 },
    'reminders.set needs a valid text',
  ],
  [
    'reminders.set',
    { reminderID: 'r-1', occurrenceID: 'o-1', text: 'x', dueAtMs: 9 },
    'reminders.set needs a valid ownerID',
  ],
  ['reminders.cancelled', {}, 'reminders.cancelled needs a valid occurrenceID'],
  [
    'reminders.delivered',
    { occurrenceID: 'o-1', attempt: 1 },
    'reminders.delivered needs a valid receipt',
  ],
  [
    'reminders.waiting',
    { occurrenceID: 'o-1', reason: 'x', attempt: 0 },
    'reminders.waiting needs a valid attempt',
  ],
  [
    'reminders.repeated',
    { occurrenceID: 'o-1' },
    'reminders.repeated is not a reminders event kind',
  ],
])('it refuses %s with %o', (kind, payload, issue) => {
  expect(parseReminderEvent(kind, payload)).toStrictEqual({ kind: 'invalid', issue });
});
