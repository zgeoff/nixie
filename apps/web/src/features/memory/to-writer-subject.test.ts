import { expect, test } from 'bun:test';
import { toWriterSubject } from './to-writer-subject.ts';

test.each([
  ['conversation', { type: 'threads.thread', id: 'conversation' }],
  ['tasks/task-1', { type: 'tasks.task', id: 'task-1' }],
])('it names the writer in thread %s', (threadID, expected) => {
  expect(toWriterSubject(threadID)).toStrictEqual(expected);
});
