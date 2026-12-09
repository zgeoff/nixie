import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { seedTranscriptRecords } from '@heynixie/models/test-utils';
import { seedDefinitionTask } from '@heynixie/tasks/test-utils';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { removeEndedTasksKeys } from './remove-ended-tasks-keys';

async function setupTest() {
  const tasks = await startTestTasks();

  return {
    ...tasks,
    readTranscripts: async () => {
      const entries = await readRecords(tasks.context.log, {
        afterSequence: 0,
        kinds: ['model.message', 'model.session_invalidated'],
      });

      return entries.map((entry) => [
        entry.record.thread,
        entry.record.kind,
        entry.record.erasable.status,
      ]);
    },
  };
}

test("it removes the transcript keys of an ended task that holds no sandbox, and keeps an open task's", async () => {
  const ctx = await setupTest();
  const ended = await seedDefinitionTask(ctx, { definitionID: 'tides', definitionHash: null });

  const open = await seedDefinitionTask(ctx, {
    definitionID: 'ferries',
    definitionHash: 'ferries-v1',
  });

  await seedTranscriptRecords(ctx.context, ended);
  await seedTranscriptRecords(ctx.context, open);
  await removeEndedTasksKeys(ctx.context);

  const transcripts = await ctx.readTranscripts();

  expect(transcripts).toStrictEqual([
    [ended, 'model.message', 'shredded'],
    [open, 'model.message', 'readable'],
    [ended, 'model.session_invalidated', 'none'],
  ]);
});

test('it writes nothing for an ended task whose keys an earlier start removed', async () => {
  const ctx = await setupTest();
  const ended = await seedDefinitionTask(ctx, { definitionID: 'tides', definitionHash: null });

  await seedTranscriptRecords(ctx.context, ended);
  await removeEndedTasksKeys(ctx.context);

  const before = await ctx.readTranscripts();

  await removeEndedTasksKeys(ctx.context);

  const after = await ctx.readTranscripts();

  expect(after).toStrictEqual(before);
});
