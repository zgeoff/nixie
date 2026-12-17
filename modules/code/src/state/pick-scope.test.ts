import { expect, test } from 'bun:test';
import { pickScope } from './pick-scope.ts';

test.each([
  { name: 'no cause', cause: [], expected: 'home' },
  { name: 'a cause with no thread', cause: [{ type: 'tasks.run', id: 'k1' }], expected: 'home' },
  {
    name: "the home thread's cause",
    cause: [{ type: 'agent.thread', id: 'home' }],
    expected: 'home',
  },
  {
    name: "a task's cause",
    cause: [
      { type: 'agent.thread', id: 'tasks/weekly-harvest' },
      { type: 'tasks.task', id: 'weekly-harvest' },
      { type: 'tasks.run', id: 'k1' },
    ],
    expected: 'tasks/weekly-harvest',
  },
  {
    name: 'a task started from another thread',
    cause: [
      { type: 'agent.thread', id: 'home' },
      { type: 'agent.thread', id: 'tasks/seed-swap' },
    ],
    expected: 'tasks/seed-swap',
  },
  {
    name: 'a cause that names the home thread again after a task',
    cause: [
      { type: 'agent.thread', id: 'home' },
      { type: 'agent.thread', id: 'tasks/seed-swap' },
      { type: 'agent.thread', id: 'home' },
    ],
    expected: 'home',
  },
])('it picks $expected for $name', (row) => {
  expect(pickScope(row.cause, 'home')).toBe(row.expected);
});
