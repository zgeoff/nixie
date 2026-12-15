import { expect, test } from 'bun:test';
import { startTestReminders } from '../test-utils';
import { buildReminderTools } from './build-reminder-tools';

test('it offers only the list to tasks and keeps the conversation tool order', async () => {
  const ctx = await startTestReminders();

  const tools = buildReminderTools(ctx.reminders);

  expect(tools.conversationOnly.map((tool) => tool.name)).toStrictEqual([
    'reminder.set',
    'reminder.update',
    'reminder.cancel',
    'reminder.snooze',
    'reminder.skip',
  ]);

  expect(tools.availableToTasks.map((tool) => tool.name)).toStrictEqual(['reminder.list']);
});
