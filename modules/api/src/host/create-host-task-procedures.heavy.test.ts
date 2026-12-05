import { expect, onTestFinished, test } from 'bun:test';
import { pauseNixieInTransaction } from '@heynixie/log/pause';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
import { readEndedRuns, writeMeterRead } from '@heynixie/tasks/runs';
import { createConversationTask, createTask } from '@heynixie/tasks/task';
import { createRouterClient } from '@orpc/server';
import invariant from 'tiny-invariant';
import { buildSeeder } from '../test-utils/build-seeder';
import { startTestAPI } from '../test-utils/start-test-api';
import { taskRaiseHooks } from '../utils/task-raise-hooks';
import { createHostTaskProcedures } from './create-host-task-procedures';

async function setupTest(options: Parameters<typeof startTestAPI>[1] = {}) {
  const api = await startTestAPI(undefined, options);

  return {
    ...api,
    client: createRouterClient(createHostTaskProcedures(api.context)),
    seed: buildSeeder(api),
  };
}

test('#stop stops a ready task', async () => {
  const ctx = await setupTest();
  const taskID = await createTask(ctx.context, 'sort the receipts');
  const stopped = await ctx.client.stop({ taskID });

  expect(stopped).toStrictEqual({ taskID, state: 'stopped', isPauseRequested: false });
});

test('#restart returns a stopped task to the state it was stopped in', async () => {
  const ctx = await setupTest();
  const taskID = await createTask(ctx.context, 'sort the receipts');

  await ctx.client.stop({ taskID });

  const restarted = await ctx.client.restart({ taskID });

  expect(restarted).toStrictEqual({ taskID, state: 'ready', isPauseRequested: false });
});

test('#pause refuses a stopped task, naming its state', async () => {
  const ctx = await setupTest();
  const taskID = await createTask(ctx.context, 'sort the receipts');

  await ctx.client.stop({ taskID });

  const settled = await Promise.allSettled([ctx.client.pause({ taskID })]);

  expect(settled).toMatchObject([
    {
      status: 'rejected',
      reason: {
        code: 'TASK_STATE_REFUSED',
        message: `task ${taskID} is stopped, which does not take this control`,
      },
    },
  ]);
});

test('#resume refuses a task that does not exist', async () => {
  const ctx = await setupTest();
  const settled = await Promise.allSettled([ctx.client.resume({ taskID: 'k3x9m2p7qa' })]);

  expect(settled).toMatchObject([
    {
      status: 'rejected',
      reason: {
        code: 'TASK_NOT_FOUND',
      },
    },
  ]);
});

test('#close refuses to close the conversation', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const settled = await Promise.allSettled([ctx.client.close({ taskID: 'conversation' })]);

  expect(settled).toMatchObject([
    {
      status: 'rejected',
      reason: {
        code: 'CONVERSATION_NEVER_CLOSES',
      },
    },
  ]);
});

test('#interrupt refuses a task with no running step', async () => {
  const ctx = await setupTest();
  const taskID = await createTask(ctx.context, 'sort the receipts');
  const settled = await Promise.allSettled([ctx.client.interrupt({ taskID })]);

  expect(settled).toMatchObject([
    {
      status: 'rejected',
      reason: {
        code: 'TASK_STATE_REFUSED',
        message: `task ${taskID} is ready, which does not take this control`,
      },
    },
  ]);
});

test('#resume refuses a task that its limit paused, naming the raise', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.pausedTask({
    starter: starter.claim,
    limits: { turns: 3, dollars: 1 },
  });

  const settled = await Promise.allSettled([ctx.client.resume({ taskID })]);

  expect(settled).toMatchObject([
    {
      status: 'rejected',
      reason: {
        code: 'TASK_STATE_REFUSED',
        message: `task ${taskID} reached its limit, and only a raise of the limit resumes it`,
      },
    },
  ]);
});

test('#raise resumes a task that its limit paused, under the raised limits', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.pausedTask({
    starter: starter.claim,
    limits: { turns: 3, dollars: 1 },
  });

  const raised = await ctx.client.raise({ taskID, dollars: 3 });

  expect(raised).toStrictEqual({
    taskID,
    state: 'ready',
    isPauseRequested: false,
    turns: 3,
    dollars: 3,
  });
});

test('#raise of the turns keeps the dollars of a task with no dollar limit at none', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.pausedTask({
    starter: starter.claim,
    limits: { turns: 3, dollars: null },
  });

  const raised = await ctx.client.raise({ taskID, turns: 9 });

  expect(raised).toStrictEqual({
    taskID,
    state: 'ready',
    isPauseRequested: false,
    turns: 9,
    dollars: null,
  });
});

test('#raise refuses a task that its limit does not hold', async () => {
  const ctx = await setupTest();
  const taskID = await createTask(ctx.context, 'sort the receipts');
  const settled = await Promise.allSettled([ctx.client.raise({ taskID, turns: 9 })]);

  expect(settled).toMatchObject([
    {
      status: 'rejected',
      reason: {
        code: 'TASK_NOT_AT_LIMIT',
        status: 409,
      },
    },
  ]);
});

test('#raise refuses limits that are not above the old ones', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.pausedTask({
    starter: starter.claim,
    limits: { turns: 3, dollars: 1 },
  });

  const settled = await Promise.allSettled([ctx.client.raise({ taskID, turns: 3 })]);

  expect(settled).toMatchObject([
    {
      status: 'rejected',
      reason: {
        code: 'LIMIT_NOT_RAISED',
        status: 409,
      },
    },
  ]);
});

test('#raise refuses a task that does not exist', async () => {
  const ctx = await setupTest();
  const settled = await Promise.allSettled([ctx.client.raise({ taskID: 'k3vq8m2xpa', turns: 9 })]);

  expect(settled).toMatchObject([
    {
      status: 'rejected',
      reason: {
        code: 'TASK_NOT_FOUND',
        status: 404,
      },
    },
  ]);
});

test('#resume exempts a ready task while nixie is paused, by the host', async () => {
  const ctx = await setupTest();
  const taskID = await createTask(ctx.context, 'sort the receipts');

  await withWriteTransaction(ctx.writer, (tx) =>
    pauseNixieInTransaction(tx, ctx.context.log, {
      cause: 'owner',
      recoveryID: null,
      by: 'host',
      definitions: ctx.context.definitions(),
    }),
  );

  const resumed = await ctx.client.resume({ taskID });

  const exempted = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['nixie.task_exempted'],
  });

  expect(resumed).toStrictEqual({ taskID, state: 'ready', isPauseRequested: false });
  expect(exempted.map((read) => read.record.payload)).toStrictEqual([{ taskID, by: 'host' }]);
});

test('#raise runs each raise hook with the limit that the sandbox of the task moved to', async () => {
  const ctx = await setupTest({ isGatewayMetered: true });

  const hooked: { taskID: string; sandbox: string }[] = [];

  taskRaiseHooks.set([
    (_context, taskID, sandboxLimit) => {
      hooked.push({ taskID, sandbox: sandboxLimit.sandbox });
    },
  ]);

  onTestFinished(() => {
    taskRaiseHooks.set([]);
  });

  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.pausedTask({
    starter: starter.claim,
    limits: { turns: 3, dollars: 1 },
  });

  const [run] = await readEndedRuns(ctx.context, { taskID, limit: 1 });

  invariant(run);

  await writeMeterRead(ctx.context, {
    taskID,
    taskRunID: run.runID,
    sandbox: 'sandbox-1',
    reason: 'step_end',
    countMicros: 250_000,
  });

  await ctx.client.raise({ taskID, dollars: 3 });

  expect(hooked).toStrictEqual([{ taskID, sandbox: 'sandbox-1' }]);
});

test('#raise runs no raise hook for a task whose sandbox no meter read moved', async () => {
  const ctx = await setupTest();

  const hooked: string[] = [];

  taskRaiseHooks.set([
    (_context, taskID) => {
      hooked.push(taskID);
    },
  ]);

  onTestFinished(() => {
    taskRaiseHooks.set([]);
  });

  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.pausedTask({
    starter: starter.claim,
    limits: { turns: 3, dollars: 1 },
  });

  await ctx.client.raise({ taskID, dollars: 3 });

  expect(hooked).toStrictEqual([]);
});
