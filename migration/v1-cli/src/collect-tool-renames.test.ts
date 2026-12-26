import { expect, test } from 'bun:test';
import { collectToolRenames } from './collect-tool-renames.ts';

test('it names the task tool of a renamed v1 tool, by its v1 name and its SDK name', () => {
  expect(
    collectToolRenames({ 'reminder.set': { operation: 'reminders.set' } }, [
      { name: 'reminders_set', operation: 'reminders.set' },
      { name: 'time_now', operation: 'time.now' },
    ]),
  ).toStrictEqual({ 'reminder.set': 'reminders_set', reminder_set: 'reminders_set' });
});

test('it names no tool for a renamed v1 tool whose operation no task may hold', () => {
  expect(
    collectToolRenames({ 'task.start': { operation: 'tasks.create' } }, [
      { name: 'time_now', operation: 'time.now' },
    ]),
  ).toStrictEqual({});
});
