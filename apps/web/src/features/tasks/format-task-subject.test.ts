import { expect, test } from 'bun:test';
import { formatTaskSubject } from './format-task-subject.ts';

test.each([
  ['Seed order', 'the task “Seed order”'],
  [null, 'a task that was since forgotten'],
])('it names the task called %p as %p', (taskName, expected) => {
  expect(formatTaskSubject(taskName)).toBe(expected);
});
