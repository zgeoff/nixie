import { expect, test } from 'bun:test';
import { pickDueStep } from './pick-due-step.ts';

test('it delivers a scheduled reminder', () => {
  const row = {
    reminder_id: 'r-1',
    occurrence_id: 'o-1',
    owner_id: 'a-1',
    set_event_id: 'e-1',
    due_at_ms: 10,
    state: 'scheduled' as const,
    receipt_event_id: null,
    receipt_seq: null,
    created_at_ms: 1,
    settled_at_ms: null,
  };

  expect(pickDueStep(row, { reminderID: 'r-1', occurrenceID: 'o-1' })).toStrictEqual({
    kind: 'deliver',
    row,
  });
});

test.each([
  ['a delivered reminder', 'delivered', 'o-1'],
  ['a cancelled reminder', 'cancelled', 'o-1'],
  ['another occurrence', 'scheduled', 'o-2'],
] as const)('it skips %s', (_name, state, occurrenceID) => {
  const row = {
    reminder_id: 'r-1',
    occurrence_id: 'o-1',
    owner_id: 'a-1',
    set_event_id: 'e-1',
    due_at_ms: 10,
    state,
    receipt_event_id: null,
    receipt_seq: null,
    created_at_ms: 1,
    settled_at_ms: null,
  };

  expect(pickDueStep(row, { reminderID: 'r-1', occurrenceID })).toStrictEqual({
    kind: 'skip',
  });
});

test('it skips a forgotten reminder', () => {
  expect(pickDueStep(undefined, { reminderID: 'r-1', occurrenceID: 'o-1' })).toStrictEqual({
    kind: 'skip',
  });
});
