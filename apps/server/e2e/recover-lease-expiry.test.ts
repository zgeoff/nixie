import { expect, test } from 'bun:test';
import { collectUnvoidedReplies, runOracle, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';

async function setupTest() {
  const nixie = await startE2ENixie();

  return { nixie };
}

test('it lets runner B take an expired lease at the next generation, and commits the step once', async () => {
  const ctx = await setupTest();

  const nixie = ctx.nixie.harness.start([
    { point: 'claim.after', kind: 'task', workID: 'conversation' },
  ]);

  await nixie.ready;

  ctx.nixie.model.addReplies({ text: 'Hi.' });

  ignoreRejection(
    nixie.request('sendMessage', { thread: 'conversation', text: 'Hello.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const runnerA = await nixie.waitForArrival('claim.after', 'conversation');

  await ctx.nixie.harness.advance(60_001);
  await ctx.nixie.waitForRecord((record) => record.stepKey === 'conversation:1');
  await nixie.request('arm', { point: 'step.commit.before', workID: 'conversation' });

  nixie.release(runnerA);

  const arrival = await nixie.waitForArrival('step.commit.before', 'conversation');

  nixie.release(arrival);
  nixie.signal('SIGTERM');

  const exit = await nixie.exited;
  const records = await ctx.nixie.readRecords();
  const oracle = await runOracle(ctx.nixie);

  expect(exit).toStrictEqual({ code: 0, signal: null });

  expect(
    records
      .filter((record) => record.kind === 'task.step_started' && record.thread === 'conversation')
      .map((record) => record.payload['generation']),
  ).toStrictEqual([1, 2]);

  expect(
    records
      .filter((record) => record.kind === 'task.step_committed' && record.thread === 'conversation')
      .map((record) => record.stepKey),
  ).toStrictEqual(['conversation:1']);

  expect(collectUnvoidedReplies(records)).toHaveLength(1);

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

test('it expires the lease of a killed nixie on restart, runs the task once, and leaves a finished task done', async () => {
  const ctx = await setupTest();

  const first = ctx.nixie.harness.start([
    { point: 'claim.after', kind: 'task', workID: 'conversation' },
  ]);

  await first.ready;

  const created = await first.request('createTask', { brief: 'Finish at once.' });

  const finishedID = String(created);

  await ctx.nixie.waitForRecord((record) => record.stepKey === `${finishedID}:1`);
  await first.request('finishTask', { taskID: finishedID });
  await ctx.nixie.waitForRecord((record) => record.stepKey === `${finishedID}:2`);

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Hello.' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await first.waitForArrival('claim.after', 'conversation');
  await first.kill();

  ctx.nixie.model.addReplies({ text: 'Hi.' });

  const second = ctx.nixie.harness.start();

  await second.ready;

  await ctx.nixie.waitForRecord((record) => record.stepKey === 'conversation:1');
  await second.kill();

  const records = await ctx.nixie.readRecords();
  const tasks = await ctx.nixie.readTasks();
  const oracle = await runOracle(ctx.nixie);

  expect(
    records
      .filter((record) => ['task.step_started', 'task.lease_expired'].includes(record.kind))
      .filter((record) => record.thread === 'conversation')
      .map((record) => [record.kind, record.payload['generation'] ?? null]),
  ).toStrictEqual([
    ['task.step_started', 1],
    ['task.lease_expired', null],
    ['task.step_started', 2],
  ]);

  expect(
    records
      .filter(
        (record) =>
          record.kind === 'task.step_committed' &&
          (record.thread === finishedID || record.thread === 'conversation'),
      )
      .map((record) => record.stepKey),
  ).toStrictEqual([`${finishedID}:1`, `${finishedID}:2`, 'conversation:1']);

  expect(tasks).toPartiallyContain({ id: finishedID, state: 'done' });
  expect(collectUnvoidedReplies(records)).toHaveLength(1);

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
