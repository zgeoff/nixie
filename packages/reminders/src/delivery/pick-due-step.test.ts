import { expect, test } from 'bun:test';
import { pickDueStep } from './pick-due-step.ts';

test.each(['scheduled', 'waiting', 'failing'] as const)('it delivers a %s reminder', (state) => {
  const row = {
    reminder_id: 'r-1',
    occurrence_id: 'o-1',
    owner_id: 'a-1',
    text: 'Water the ferns',
    due_at_ms: 10,
    state,
    attempts: 0,
    last_reason: null,
    receipt: null,
    created_at_ms: 1,
    settled_at_ms: null,
  };

  expect(pickDueStep(row, { reminderID: 'r-1', occurrenceID: 'o-1' })).toStrictEqual({
    kind: 'deliver',
    row,
  });
});

test.each([
  ['a delivered reminder', 'delivered', 'o-1', 'reminder delivered'],
  ['a cancelled reminder', 'cancelled', 'o-1', 'reminder cancelled'],
  ['another occurrence', 'scheduled', 'o-2', 'stale occurrence'],
] as const)('it skips %s without calling the receiver', (_name, state, occurrenceID, why) => {
  const row = {
    reminder_id: 'r-1',
    occurrence_id: 'o-1',
    owner_id: 'a-1',
    text: 'Water the ferns',
    due_at_ms: 10,
    state,
    attempts: 0,
    last_reason: null,
    receipt: null,
    created_at_ms: 1,
    settled_at_ms: null,
  };

  expect(pickDueStep(row, { reminderID: 'r-1', occurrenceID })).toStrictEqual({
    kind: 'skip',
    why,
  });
});

test('it skips a forgotten reminder without calling the receiver', () => {
  expect(pickDueStep(undefined, { reminderID: 'r-1', occurrenceID: 'o-1' })).toStrictEqual({
    kind: 'skip',
    why: 'no such reminder',
  });
});
