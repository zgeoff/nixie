import { expect, test } from 'bun:test';
import { formatHoldContext } from './format-hold-context.ts';

test.each([
  [null, null, null],
  ['task-7', null, 'Task task-7 asked for it.'],
  ['task-7', 'job-2', 'Task task-7 asked for it, in job job-2.'],
  [null, 'job-2', 'Job job-2 asked for it.'],
])('it names task %p and job %p', (taskID, jobID, expected) => {
  expect(formatHoldContext({ taskID, jobID })).toBe(expected);
});
