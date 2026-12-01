import { expect, test } from 'bun:test';
import { isToolDeferred } from './is-tool-deferred';

test.each([
  'memory.recall',
  'memory.remember',
  'memory.edit',
  'notebook.read',
  'notebook.find',
  'notebook.write',
  'notebook.edit',
  'log.read',
  'skill_read',
  'time.now',
  'web_fetch',
  'search',
  'reminder.set',
  'reminders.list',
  'task.message',
  'tasks.list',
  'task.report',
  'turn.end_silently',
])('it keeps %s loaded', (name) => {
  expect(isToolDeferred(name)).toBe(false);
});

test.each(['memory.pin', 'computer.run', 'task.start', 'tracker.item_get', 'reminder.update'])(
  'it defers %s',
  (name) => {
    expect(isToolDeferred(name)).toBe(true);
  },
);
