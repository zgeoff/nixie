import { expect, test } from 'bun:test';
import { pickPastThread } from './pick-past-thread.ts';

test.each([
  ['tasks/task-1/run-1', 'tasks/task-1/run-1'],
  ['tasks/task-1', 'tasks/task-1'],
  ['tasks/task-1/run-2', null],
  ['tasks/task-10/run-1', null],
  ['conversation', null],
  [null, null],
])('it reads a link to %p as the past thread %p', (asked, past) => {
  expect(pickPastThread({ taskID: 'task-1', threadID: 'tasks/task-1/run-2' }, asked)).toBe(past);
});
