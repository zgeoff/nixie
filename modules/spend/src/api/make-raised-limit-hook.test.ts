import { expect, test } from 'bun:test';
import { createHostTaskProcedures } from '@heynixie/api';
import { buildSeeder } from '@heynixie/api/test-utils';
import { readEndedRuns, writeMeterRead } from '@heynixie/tasks/runs';
import { waitForCondition } from '@heynixie/testing';
import { createRouterClient } from '@orpc/server';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { startTestSpendAPI } from '../test-utils/start-test-spend-api';

async function setupTest(options: Parameters<typeof startTestSpendAPI>[1] = {}) {
  const api = await startTestSpendAPI(undefined, options);

  const seed = buildSeeder(api);

  const writePausedTaskWithRead = async () => {
    const starter = await seed.conversationStep();

    const taskID = await seed.pausedTask({
      starter: starter.claim,
      limits: { turns: 3, dollars: 1 },
    });

    const [run] = await readEndedRuns(api.context, { taskID, limit: 1 });

    invariant(run);

    await writeMeterRead(api.context, {
      taskID,
      taskRunID: run.runID,
      sandbox: 'sandbox-1',
      reason: 'step_end',
      countMicros: 250_000,
    });

    return { taskID, runID: run.runID };
  };

  return {
    ...api,
    client: createRouterClient(createHostTaskProcedures(api.context)),
    seed,
    writePausedTaskWithRead,
  };
}

test('it sets the limit of the sandbox the gateway counts for the task, after the raise commits', async () => {
  const ctx = await setupTest({ isGatewayMetered: true });
  const task = await ctx.writePausedTaskWithRead();

  await ctx.client.raise({ taskID: task.taskID, dollars: 3 });

  await waitForCondition(() => ctx.spendGateway.patchSandbox.mock.calls.length === 1);

  expect(ctx.spendGateway.patchSandbox.mock.calls).toStrictEqual([
    ['sandbox-1', { dollars: 3.25 }, 0],
  ]);
});

test('it sets the limit again after the gateway did not answer the first call', async () => {
  const clock = createFakeClock({ startMs: 1_000_000 });

  const ctx = await setupTest({ isGatewayMetered: true, writerClock: clock });
  const task = await ctx.writePausedTaskWithRead();

  ctx.spendGateway.patchSandbox.mockResolvedValueOnce({ kind: 'unreachable', reason: 'no answer' });

  await ctx.client.raise({ taskID: task.taskID, dollars: 3 });

  await waitForCondition(() => clock.countPending() === 1);

  clock.advance(5000);

  await waitForCondition(() => ctx.spendGateway.patchSandbox.mock.calls.length === 2);

  expect(ctx.spendGateway.patchSandbox.mock.calls).toStrictEqual([
    ['sandbox-1', { dollars: 3.25 }, 0],
    ['sandbox-1', { dollars: 3.25 }, 0],
  ]);
});

test('it sets no limit on the retry once a step has read the sandbox again and set its own', async () => {
  const clock = createFakeClock({ startMs: 1_000_000 });

  const ctx = await setupTest({ isGatewayMetered: true, writerClock: clock });
  const task = await ctx.writePausedTaskWithRead();

  ctx.spendGateway.patchSandbox.mockResolvedValueOnce({ kind: 'unreachable', reason: 'no answer' });

  await ctx.client.raise({ taskID: task.taskID, dollars: 3 });

  await waitForCondition(() => clock.countPending() === 1);

  await writeMeterRead(ctx.context, {
    taskID: task.taskID,
    taskRunID: task.runID,
    sandbox: 'sandbox-1',
    reason: 'step_start',
    countMicros: 300_000,
  });

  clock.advance(5000);

  await waitForCondition(() => ctx.logged.some((line) => line.includes('sandbox_limit_stale')));

  expect(ctx.spendGateway.patchSandbox.mock.calls).toStrictEqual([
    ['sandbox-1', { dollars: 3.25 }, 0],
  ]);
});

test('it sets no limit for a task run that no gateway counts', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.pausedTask({
    starter: starter.claim,
    limits: { turns: 3, dollars: 1 },
  });

  await ctx.client.raise({ taskID, dollars: 3 });

  expect(ctx.spendGateway.patchSandbox.mock.calls).toStrictEqual([]);
});
