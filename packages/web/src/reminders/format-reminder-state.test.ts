import { expect, test } from 'bun:test';
import { formatReminderState } from './format-reminder-state.ts';

test.each([
  ['scheduled', 'scheduled'],
  ['waiting', 'due, waiting for the conversation'],
  ['failing', 'due; the delivery failed and nixie retries it'],
  ['delivered', 'delivered'],
  ['cancelled', 'cancelled'],
] as const)('it describes a %s reminder', (state, expected) => {
  expect(formatReminderState(state)).toBe(expected);
});
