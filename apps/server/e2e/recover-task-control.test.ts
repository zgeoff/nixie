import { expect, test } from 'bun:test';
import { createTestClient, runOracle, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';

async function setupTest() {
  const nixie = await startE2ENixie();

  return { nixie };
}

test('it leaves a task running when nixie dies before a stop commits, and stops it once on the retry', async () => {
  const ctx = await setupTest();

  const first = ctx.nixie.harness.start();

  await first.ready;

  const created = await first.request('createTask', { brief: 'Wait an hour.' });

  const taskID = String(created);

  await ctx.nixie.waitForRecord((record) => record.stepKey === `${taskID}:1`);
  await first.request('arm', { point: 'control.commit.before', kind: 'task', workID: taskID });

  ignoreRejection(
    first.request('controlTask', { taskID, control: 'stop' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await first.waitForArrival('control.commit.before', taskID);
  await first.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  const tasksAfterRestart = await ctx.nixie.readTasks();
  const recordsAfterRestart = await ctx.nixie.readRecords();

  await second.request('controlTask', { taskID, control: 'stop' });
  await second.kill();

  const records = await ctx.nixie.readRecords();
  const oracle = await runOracle(ctx.nixie);

  expect(tasksAfterRestart).toPartiallyContain({ id: taskID, state: 'waiting' });
  expect(recordsAfterRestart.filter((record) => record.kind === 'task.stopped')).toStrictEqual([]);
  expect(records.filter((record) => record.kind === 'task.stopped')).toHaveLength(1);

  expect(oracle).toStrictEqual({
    repeatedStepKeys: [],
    repeatedActions: [],
    strayCalls: [],
    strayReplies: [],
    heldLeases: [],
    unreadyTasks: [],
    changedEndStates: [],
    projectionDrift: [],
  });
});

test('it leaves a task running when nixie dies before a stop through the task API commits, and stops it once on the retry', async () => {
  const ctx = await setupTest();

  const first = ctx.nixie.harness.start();

  await first.ready;

  const api = await createTestClient(first);
  const created = await first.request('createTask', { brief: 'Wait an hour.' });

  const taskID = String(created);

  await ctx.nixie.waitForRecord((record) => record.stepKey === `${taskID}:1`);
  await first.request('arm', { point: 'control.commit.before', kind: 'task', workID: taskID });

  const clientActionID = crypto.randomUUID();
  const stopping = api.client.tasks.stop({ taskID, clientActionID });

  ignoreRejection(stopping, 'the test kills nixie, which can end the request with no answer');

  await first.waitForArrival('control.commit.before', taskID);
  await first.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  const tasksAfterRestart = await ctx.nixie.readTasks();
  const recordsAfterRestart = await ctx.nixie.readRecords();
  const retryApi = await createTestClient(second, { token: api.token });

  await retryApi.client.tasks.stop({ taskID, clientActionID });
  await second.kill();

  const records = await ctx.nixie.readRecords();
  const oracle = await runOracle(ctx.nixie);

  expect(tasksAfterRestart).toPartiallyContain({ id: taskID, state: 'waiting' });
  expect(recordsAfterRestart.filter((record) => record.kind === 'task.stopped')).toStrictEqual([]);
  expect(records.filter((record) => record.kind === 'task.stopped')).toHaveLength(1);

  expect(oracle).toStrictEqual({
    repeatedStepKeys: [],
    repeatedActions: [],
    strayCalls: [],
    strayReplies: [],
    heldLeases: [],
    unreadyTasks: [],
    changedEndStates: [],
    projectionDrift: [],
  });
});
