import { expect, test } from 'bun:test';
import { findCallingThread } from './find-calling-thread.ts';

test.each([
  [
    'the first thread',
    [
      { type: 'tasks.task', id: 'dig' },
      { type: 'threads.thread', id: 'a' },
      { type: 'threads.thread', id: 'b' },
    ],
    'a',
  ],
  ['nothing for the user', [], null],
])('it finds %s', (_what, cause, expected) => {
  expect(findCallingThread(cause)).toBe(expected);
});
