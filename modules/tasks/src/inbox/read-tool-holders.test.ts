import { expect, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log/records';
import { claimTask } from '../task/projection/claim-task';
import { seedClosedTask } from '../test-utils/seed-closed-task';
import { seedConversationStep } from '../test-utils/seed-conversation-step';
import { seedDefinitionTask } from '../test-utils/seed-definition-task';
import { seedDoneTask } from '../test-utils/seed-done-task';
import { seedFailedTask } from '../test-utils/seed-failed-task';
import { seedOpenDefinitionRun } from '../test-utils/seed-open-definition-run';
import { seedPausedTask } from '../test-utils/seed-paused-task';
import { seedRunningTask } from '../test-utils/seed-running-task';
import { seedStoppedTask } from '../test-utils/seed-stopped-task';
import { seedTask } from '../test-utils/seed-task';
import { seedWaitingTask } from '../test-utils/seed-waiting-task';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { readToolHolders } from './read-tool-holders';

async function setupTest() {
  const tasks = await startTestTasks();

  return {
    ...tasks,
    readHolders: (tool: string) =>
      withWriteTransaction(tasks.writer, (tx) => readToolHolders(tx, tasks.context, tool)),
    startDefinitionRun: async (definitionID: string, tools: readonly string[]) => {
      const hash = `${definitionID}-hash`;

      const taskID = await seedDefinitionTask(tasks, {
        definitionID,
        definitionHash: hash,
        version: { tools },
      });

      await seedOpenDefinitionRun(tasks.context, { taskID, definitionID, definitionHash: hash });

      return taskID;
    },
  };
}

test('it finds the task whose open run holds the tool by its name', async () => {
  const ctx = await setupTest();
  const holder = await ctx.startDefinitionRun('chase-items', ['tracker.item_get']);

  await ctx.startDefinitionRun('water-plants', ['notes_read']);

  const holders = await ctx.readHolders('tracker.item_get');

  expect(holders).toStrictEqual([holder]);
});

test('it finds the task whose open run lists every tool of the server', async () => {
  const ctx = await setupTest();
  const holder = await ctx.startDefinitionRun('chase-items', ['tracker.*']);

  await ctx.startDefinitionRun('water-plants', ['metrics.*']);

  const holders = await ctx.readHolders('tracker.item_get');

  expect(holders).toStrictEqual([holder]);
});

test('it finds a started task that was started with the tool', async () => {
  const ctx = await setupTest();
  const starter = await seedConversationStep(ctx.context);

  const holder = await seedTask(ctx.context, {
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  await claimTask(ctx.context, { holder: 'runner', leaseMs: 60_000, taskID: holder });

  await seedTask(ctx.context, {
    starter: starter.claim,
    name: 'Read notes',
    brief: 'Read the notes.',
    options: { tools: ['notes_read'] },
  });

  const holders = await ctx.readHolders('tracker.item_get');

  expect(holders).toStrictEqual([holder]);
});

test('it finds no task for a definition that holds the tool but has no open run', async () => {
  const ctx = await setupTest();

  await seedDefinitionTask(ctx, {
    definitionID: 'chase-items',
    definitionHash: 'chase-items-hash',
    version: { tools: ['tracker.item_get'] },
  });

  const holders = await ctx.readHolders('tracker.item_get');

  expect(holders).toStrictEqual([]);
});

test.each([
  ['ready', seedTask],
  ['running', seedRunningTask],
  ['waiting', seedWaitingTask],
  ['stopped', seedStoppedTask],
])('it finds a %s task started with the tool', async (_state, seedStartedTask) => {
  const ctx = await setupTest();
  const starter = await seedConversationStep(ctx.context);

  const holder = await seedStartedTask(ctx.context, {
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  const holders = await ctx.readHolders('tracker.item_get');

  expect(holders).toStrictEqual([holder]);
});

test('it finds a paused task started with the tool', async () => {
  const ctx = await setupTest();
  const starter = await seedConversationStep(ctx.context);

  const holder = await seedPausedTask(ctx.context, {
    starter: starter.claim,
    limits: { turns: 3, dollars: 2 },
    options: { tools: ['tracker.item_get'] },
  });

  const holders = await ctx.readHolders('tracker.item_get');

  expect(holders).toStrictEqual([holder]);
});

test.each([
  ['done', seedDoneTask],
  ['failed', seedFailedTask],
  ['closed', seedClosedTask],
])('it finds no %s task started with the tool', async (_state, seedStartedTask) => {
  const ctx = await setupTest();
  const starter = await seedConversationStep(ctx.context);

  await seedStartedTask(ctx.context, {
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  const holders = await ctx.readHolders('tracker.item_get');

  expect(holders).toStrictEqual([]);
});
