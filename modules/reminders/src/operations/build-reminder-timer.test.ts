import { expect, test } from 'bun:test';
import { buildReminderTimer } from './build-reminder-timer.ts';

test('it keys the timer by the occurrence and carries only IDs', () => {
  expect(buildReminderTimer({ reminderID: 'r-1', occurrenceID: 'o-1', dueAtMs: 42 })).toStrictEqual(
    {
      key: 'reminders/o-1',
      topic: 'reminders',
      dueAtMs: 42,
      payload: { reminderID: 'r-1', occurrenceID: 'o-1' },
    },
  );
});
