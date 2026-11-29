import { expect, test } from 'bun:test';
import { runOracle, startE2ENixie } from '@heynixie/server/test-utils';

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

  void first.request('controlTask', { taskID, control: 'stop' });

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
