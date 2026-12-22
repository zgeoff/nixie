import { expect, test } from 'bun:test';
import { pickTaskThreadID } from './pick-task-thread-id.ts';

test.each([
  { threadID: 'tasks/sow-peas/run-1', taskThreadID: 'tasks/sow-peas' },
  { threadID: 'tasks/sow-peas', taskThreadID: null },
  { threadID: 'conversation', taskThreadID: null },
  { threadID: 'garden/sow-peas/run-1', taskThreadID: null },
])("it gives $taskThreadID as the task's thread of $threadID", (row) => {
  expect(pickTaskThreadID(row.threadID)).toBe(row.taskThreadID);
});
