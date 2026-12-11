import { expect, test } from 'bun:test';
import { readRecords, writeRecords } from '@heynixie/log/records';
import { seedDefinitionTask } from '@heynixie/tasks/test-utils';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { removeForgottenThreadSummaries } from './remove-forgotten-thread-summaries';

async function setupTest() {
  const tasks = await startTestTasks();

  return {
    ...tasks,
    writeThreadRecords: (thread: string) =>
      writeRecords(tasks.context.log, [
        {
          kind: 'model.reply',
          definitions: { snapshotHash: 'sha256:test' },
          thread,
          payload: { messageID: crypto.randomUUID() },
          erasable: { text: 'The tide turns at four.' },
        },
        {
          kind: 'model.session_summarized',
          definitions: { snapshotHash: 'sha256:test' },
          thread,
          payload: { throughSequence: 0 },
          erasable: { text: 'You read that the tide turns at four.' },
        },
      ]),
    readSummaryStatuses: async (thread: string) => {
      const entries = await readRecords(tasks.context.log, {
        afterSequence: 0,
        kinds: ['model.session_summarized'],
        thread,
      });

      return entries.map((entry) => entry.record.erasable.status);
    },
  };
}

test.each([
  ['an ended task', null],
  ['an open task', 'tides-v1'],
])(
  "it removes the summary keys of %s's thread when a forget names a record on it",
  async (_title, definitionHash) => {
    const ctx = await setupTest();
    const taskID = await seedDefinitionTask(ctx, { definitionID: 'tides', definitionHash });
    const [forgotten] = await ctx.writeThreadRecords(taskID);

    await removeForgottenThreadSummaries(ctx.context, {
      recordSequence: forgotten?.sequence ?? 0,
    });

    const statuses = await ctx.readSummaryStatuses(taskID);

    expect(statuses).toStrictEqual(['shredded']);
  },
);

test("it keeps the summaries of a task's thread when the forget names a record on another thread", async () => {
  const ctx = await setupTest();
  const taskID = await seedDefinitionTask(ctx, { definitionID: 'tides', definitionHash: null });

  await ctx.writeThreadRecords(taskID);

  const [forgotten] = await ctx.writeThreadRecords('conversation');

  await removeForgottenThreadSummaries(ctx.context, { recordSequence: forgotten?.sequence ?? 0 });

  const statuses = await ctx.readSummaryStatuses(taskID);

  expect(statuses).toStrictEqual(['readable']);
});
