import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { seedTranscriptRecords } from '@heynixie/models/test-utils';
import { seedDefinitionTask } from '@heynixie/tasks/test-utils';
import { seedTaskEndInvalidation } from './seed-task-end-invalidation';
import { startTestTasks } from './start-test-tasks';

function setupTest() {
  return startTestTasks();
}

test("it leaves the task_end invalidation on an ended task's thread", async () => {
  const ctx = await setupTest();
  const taskID = await seedDefinitionTask(ctx, { definitionID: 'tides', definitionHash: null });

  await seedTranscriptRecords(ctx.context, taskID);

  const record = await seedTaskEndInvalidation(ctx.context, taskID);

  const entries = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['model.session_invalidated'],
  });

  expect(entries.map((entry) => entry.record)).toMatchObject([
    { sequence: record.sequence, thread: taskID, payload: { scope: 'task_end' } },
  ]);
});
