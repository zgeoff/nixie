import { expect, test } from 'bun:test';
import { parseReminderRow } from './parse-reminder-row.ts';

test('it reads a stored reminder row', () => {
  const row = {
    reminder_id: 'r-1',
    occurrence_id: 'o-1',
    owner_id: 'a-1',
    set_event_id: 'e-1',
    due_at_ms: 10,
    state: 'failing' as const,
    attempts: 2,
    last_reason_event_id: 'e-2',
    receipt_event_id: null,
    created_at_ms: 1,
    settled_at_ms: null,
  };

  expect(parseReminderRow(row)).toStrictEqual(row);
});

test.each([
  ['an unknown state', { state: 'snoozed' }],
  ['a numeric set event ID', { set_event_id: 7 }],
  ['a text due time', { due_at_ms: '10' }],
])('it throws on %s, which only a bug can store', (_name, change) => {
  const row = {
    reminder_id: 'r-1',
    occurrence_id: 'o-1',
    owner_id: 'a-1',
    set_event_id: 'e-1',
    due_at_ms: 10,
    state: 'scheduled',
    attempts: 0,
    last_reason_event_id: null,
    receipt_event_id: null,
    created_at_ms: 1,
    settled_at_ms: null,
    ...change,
  };

  expect(() => parseReminderRow(row)).toThrow();
});
