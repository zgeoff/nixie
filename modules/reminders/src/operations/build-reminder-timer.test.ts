import { expect, test } from 'bun:test';
import { buildReminderTimer } from './build-reminder-timer.ts';

test('it keys the timer by the occurrence, carries only IDs and names the reminder as a copy', () => {
  const timer = buildReminderTimer({ reminderID: 'r-1', occurrenceID: 'o-1', dueAtMs: 42 });

  expect(timer).toStrictEqual({
    key: 'reminders/o-1',
    topic: 'reminders',
    dueAtMs: 42,
    payload: { reminderID: 'r-1', occurrenceID: 'o-1' },
    copies: { type: 'reminders.reminder', id: 'r-1' },
  });
});
