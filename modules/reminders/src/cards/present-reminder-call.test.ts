import { expect, test } from 'bun:test';
import type { ReminderView } from '../types.ts';
import { presentReminderCall } from './present-reminder-call.ts';

function setupTest() {
  const reminder: ReminderView = {
    reminderID: 'r-1',
    occurrenceID: 'o-1',
    ownerID: 'a-1',
    text: 'Water the ferns',
    dueAtMs: Date.UTC(2031, 2, 4, 18, 0, 0),
    state: 'scheduled',
    attempts: 0,
    lastReason: null,
    receipt: null,
    createdAtMs: 1,
    settledAtMs: null,
  };

  const listReminders = () => Promise.resolve({ kind: 'done' as const, value: [reminder] });

  return { listReminders };
}

test('it shows the reminder and its new time on a reschedule', async () => {
  const ctx = setupTest();

  const card = await presentReminderCall(
    'reminders.reschedule',
    { reminderID: 'r-1', dueAtMs: Date.UTC(2031, 2, 5, 9, 0, 0) },
    ctx.listReminders,
  );

  expect(card).toStrictEqual({
    sentence: 'Move a reminder',
    fields: [
      { label: 'Reminder', value: 'Water the ferns' },
      { label: 'Due', value: '2031-03-04T18:00:00.000Z' },
      { label: 'New time', value: '2031-03-05T09:00:00.000Z' },
    ],
    approveLabel: 'Move reminder',
    drawnFrom: `scheduled at ${Date.UTC(2031, 2, 4, 18, 0, 0)}`,
  });
});

test('it says so when the reminder a cancel names is gone', async () => {
  const ctx = setupTest();

  const card = await presentReminderCall(
    'reminders.cancel',
    { reminderID: 'r-9' },
    ctx.listReminders,
  );

  expect(card?.fields).toStrictEqual([{ label: 'Reminder', value: 'gone, or not yours to see' }]);
});
