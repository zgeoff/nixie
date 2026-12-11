import { expect, test } from 'bun:test';
import { readRecords, writeRecords } from '@heynixie/log/records';
import { removeTranscriptKeys } from '@heynixie/models';
import { seedTranscriptRecords } from '@heynixie/models/test-utils';
import { seedDefinitionTask } from '@heynixie/tasks/test-utils';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { removeEndedTaskKeys } from './remove-ended-task-keys';

async function setupTest() {
  const tasks = await startTestTasks();

  return {
    ...tasks,
    readThread: async (thread: string) => {
      const entries = await readRecords(tasks.context.log, { afterSequence: 0 });

      return entries
        .filter((entry) => entry.record.thread === thread)
        .map((entry) => [entry.record.kind, entry.record.erasable.status]);
    },
  };
}

test("it invalidates an ended task's session, then removes the keys of the transcript before it", async () => {
  const ctx = await setupTest();
  const taskID = await seedDefinitionTask(ctx, { definitionID: 'tides', definitionHash: null });

  await seedTranscriptRecords(ctx.context, taskID);
  await removeEndedTaskKeys(ctx.context, taskID);

  const thread = await ctx.readThread(taskID);

  expect(thread).toStrictEqual([
    ['task.created', 'none'],
    ['task.definition_set', 'none'],
    ['task.definition_set', 'none'],
    ['model.transcript_opened', 'shredded'],
    ['model.request_started', 'none'],
    ['model.message', 'shredded'],
    ['model.input_added', 'shredded'],
    ['model.request_started', 'none'],
    ['model.request_ended', 'shredded'],
    ['model.session_invalidated', 'none'],
  ]);
});

test("it removes the key of an ended task's summary with its transcript's", async () => {
  const ctx = await setupTest();
  const taskID = await seedDefinitionTask(ctx, { definitionID: 'tides', definitionHash: null });

  await seedTranscriptRecords(ctx.context, taskID);

  await writeRecords(ctx.context.log, [
    {
      kind: 'model.session_summarized',
      definitions: { snapshotHash: 'sha256:test' },
      thread: taskID,
      payload: { throughSequence: 0 },
      erasable: { text: 'You read the tide table for Saturday.' },
    },
  ]);

  await removeEndedTaskKeys(ctx.context, taskID);

  const thread = await ctx.readThread(taskID);

  expect(thread.filter(([kind]) => kind === 'model.session_summarized')).toStrictEqual([
    ['model.session_summarized', 'shredded'],
  ]);
});

test("it removes an ended task's summary keys when a kill left them after its transcript's keys went", async () => {
  const ctx = await setupTest();
  const taskID = await seedDefinitionTask(ctx, { definitionID: 'tides', definitionHash: null });

  await seedTranscriptRecords(ctx.context, taskID);

  const [summary] = await writeRecords(ctx.context.log, [
    {
      kind: 'model.session_summarized',
      definitions: { snapshotHash: 'sha256:test' },
      thread: taskID,
      payload: { throughSequence: 0 },
      erasable: { text: 'You read the tide table for Saturday.' },
    },
  ]);

  await removeTranscriptKeys(ctx.context.log, taskID, (summary?.sequence ?? 0) + 1);
  await removeEndedTaskKeys(ctx.context, taskID);

  const thread = await ctx.readThread(taskID);

  expect(thread.filter(([kind]) => kind === 'model.session_summarized')).toStrictEqual([
    ['model.session_summarized', 'shredded'],
  ]);
});

test('it marks the invalidation it writes as the end of the task, which no forget writes', async () => {
  const ctx = await setupTest();
  const taskID = await seedDefinitionTask(ctx, { definitionID: 'tides', definitionHash: null });

  await seedTranscriptRecords(ctx.context, taskID);
  await removeEndedTaskKeys(ctx.context, taskID);

  const entries = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['model.session_invalidated'],
  });

  expect(entries.map((entry) => entry.record.payload)).toStrictEqual([{ scope: 'task_end' }]);
});

test('it removes no key and writes nothing for a task whose definition was restored after it ended', async () => {
  const ctx = await setupTest();
  const taskID = await seedDefinitionTask(ctx, { definitionID: 'tides', definitionHash: null });

  await seedDefinitionTask(ctx, { definitionID: 'tides', definitionHash: 'tides-v2' });
  await seedTranscriptRecords(ctx.context, taskID);

  const before = await ctx.readThread(taskID);

  await removeEndedTaskKeys(ctx.context, taskID);

  const after = await ctx.readThread(taskID);

  expect(after).toStrictEqual(before);
});

test('it writes nothing for an ended task whose thread holds no transcript', async () => {
  const ctx = await setupTest();
  const taskID = await seedDefinitionTask(ctx, { definitionID: 'tides', definitionHash: null });
  const before = await ctx.readThread(taskID);

  await removeEndedTaskKeys(ctx.context, taskID);

  const after = await ctx.readThread(taskID);

  expect(after).toStrictEqual(before);
});
