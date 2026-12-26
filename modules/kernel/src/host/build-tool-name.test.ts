import { expect, test } from 'bun:test';
import { buildToolName } from './build-tool-name.ts';

test.each([
  ['reminders.set', undefined, 'reminders_set'],
  ['code.send-file', undefined, 'code_send_file'],
  ['tasks.send', 'tasks_message', 'tasks_message'],
])('it names %s with alias %p as %s', (operation, alias, toolName) => {
  expect(buildToolName(operation, alias)).toBe(toolName);
});
