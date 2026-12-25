import { expect, test } from 'bun:test';
import { toWriterSubject } from './to-writer-subject.ts';

test('it names the conversation by its thread', () => {
  expect(toWriterSubject('conversation')).toStrictEqual({
    type: 'threads.thread',
    id: 'conversation',
  });
});

test("it returns null for a task's thread", () => {
  expect(toWriterSubject('tasks/task-1')).toBeNull();
});
