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
  'skill.read',
  'time.now',
  'web.fetch',
  'web.search',
  'reminder.set',
  'reminder.list',
  'task.message',
  'task.list',
  'task.report',
  'turn.end_silently',
  'call.hang_up',
])('it keeps %s loaded', (name) => {
  expect(isToolDeferred(name, { isOwnTool: () => true })).toBe(false);
});

test.each(['memory.pin', 'computer.run', 'task.start', 'reminder.update'])(
  'it defers %s',
  (name) => {
    expect(isToolDeferred(name, { isOwnTool: () => true })).toBe(true);
  },
);

test('it defers a server tool that shares the name of a loaded tool of its own', () => {
  expect(isToolDeferred('call.hang_up', { isOwnTool: () => false })).toBe(true);
});
