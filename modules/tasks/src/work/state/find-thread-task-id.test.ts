import { expect, test } from 'bun:test';
import { findThreadTaskID } from './find-thread-task-id.ts';

test.each([
  ['the thread of an ongoing task', 'tasks/ferries', 'ferries'],
  ['a thread of its own for one start', 'tasks/ferries/monday', 'ferries'],
  ['a thread of another feature', 'conversation-inbox/ferries', null],
  ['a thread with no slash', 'conversation', null],
])('it finds the task of %s', (_scenario, threadID, expected) => {
  expect(findThreadTaskID(threadID)).toBe(expected);
});
