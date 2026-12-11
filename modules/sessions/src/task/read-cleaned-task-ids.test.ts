import { expect, test } from 'bun:test';
import { writeRecords } from '@heynixie/log/records';
import { buildTaskSeeder } from '@heynixie/tasks/test-utils';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { readCleanedTaskIDs } from './read-cleaned-task-ids';

async function setupTest() {
  const tasks = await startTestTasks();

  return {
    ...tasks,
    seed: buildTaskSeeder({ context: tasks.context }),
    writeReply: async (thread: string) => {
      const [record] = await writeRecords(tasks.context.log, [
        {
          kind: 'model.reply',
          definitions: { snapshotHash: 'sha256:test' },
          thread,
          payload: { messageID: crypto.randomUUID() },
          erasable: { text: 'The tide turns at four.' },
        },
      ]);

      return record?.sequence ?? 0;
    },
  };
}

test('it cleans the session of a task that reads no memory when a forget names a record on another thread', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const reader = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Read the log.',
    options: { memory: 'none' },
  });

  const sequence = await ctx.writeReply('conversation');
  const cleaned = await readCleanedTaskIDs(ctx.context, { recordSequence: sequence });

  expect(cleaned).toStrictEqual([reader]);
});

test('it cleans the session of a task that reads no memory when the conversation resets', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const reader = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Read the log.',
    options: { memory: 'none' },
  });

  const sequence = await ctx.writeReply('conversation');
  const cleaned = await readCleanedTaskIDs(ctx.context, { resetSequence: sequence });

  expect(cleaned).toStrictEqual([reader]);
});

test('it leaves the session of a task that reads no memory alone when a forget names a memory item', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Read the log.',
    options: { memory: 'none' },
  });

  const cleaned = await readCleanedTaskIDs(ctx.context, { itemID: 'item-1' });

  expect(cleaned).toStrictEqual([]);
});
