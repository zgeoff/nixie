import { expect, test } from 'bun:test';
import { pickToldThreadID } from './pick-told-thread-id.ts';

test.each([
  [
    'the thread of the run',
    'tasks/task-1',
    { thread_id: 'tasks/task-1/run-1' },
    'tasks/task-1/run-1',
  ],
  ['the thread of an ongoing task with no run', 'tasks/task-1/again', null, 'tasks/task-1/again'],
  ['the task itself when no run opened a thread', null, null, 'tasks/task-1'],
])('it names %s', (_title, threadID, run, named) => {
  expect(pickToldThreadID({ task_id: 'task-1', thread_id: threadID }, run)).toBe(named);
});
