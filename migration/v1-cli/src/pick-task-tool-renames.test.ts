import { expect, test } from 'bun:test';
import { pickTaskToolRenames } from './pick-task-tool-renames.ts';

test('it maps each renamed v1 tool to the v2 tool name of its operation, and leaves out gone tools', () => {
  expect(
    pickTaskToolRenames({
      'reminder.set': { kind: 'renamed', operation: 'reminders.set' },
      'notebook.read_history': { kind: 'renamed', operation: 'notebook.versions' },
      'reminder.snooze': { kind: 'gone', fix: 'move the reminder instead' },
    }),
  ).toStrictEqual({
    'reminder.set': 'reminders_set',
    'notebook.read_history': 'notebook_versions',
  });
});
