import { expect, test } from 'bun:test';
import { formatHoldContext } from './format-hold-context.ts';

test.each([
  [null, null, null, null],
  ['task-7', 'Seed order', null, 'The task “Seed order” asked for it.'],
  ['task-7', 'Seed order', 'job-2', 'The task “Seed order” asked for it, on its schedule.'],
  ['task-7', null, null, 'A task that was since forgotten asked for it.'],
  [null, null, 'job-2', 'A scheduled task asked for it.'],
])('it names task %p called %p in job %p', (taskID, taskName, jobID, expected) => {
  expect(formatHoldContext({ taskID, taskName, jobID })).toBe(expected);
});
