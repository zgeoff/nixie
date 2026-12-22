import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { runHostCommand, runOracle, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';

async function setupTest() {
  const nixie = await startE2ENixie();

  return { nixie };
}

test('it refuses a second process while the first holds the writer lock, and lets it start once the first is gone', async () => {
  const ctx = await setupTest();

  const processA = ctx.nixie.harness.start();

  await processA.ready;

  const epochBefore = await ctx.nixie.readWriterEpoch();
  const recordsBefore = await ctx.nixie.readRecords();

  const refused = ctx.nixie.harness.start();

  const refusedExit = await refused.exited;
  const epochAfterRefusal = await ctx.nixie.readWriterEpoch();
  const recordsAfterRefusal = await ctx.nixie.readRecords();

  ctx.nixie.model.addReplies({ text: 'Hi.' });

  ignoreRejection(
    processA.request('sendMessage', { thread: 'conversation', text: 'Hello.' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await ctx.nixie.waitForRecord((record) => record.stepKey === 'conversation:1');
  await processA.kill();

  const processB = ctx.nixie.harness.start([{ point: 'restart_sweep.step.5' }]);

  const arrival = await processB.waitForArrival('restart_sweep.step.5');

  processB.release(arrival);

  await processB.ready;

  const epochAfterB = await ctx.nixie.readWriterEpoch();

  await processB.kill();

  const oracle = await runOracle(ctx.nixie);

  expect(refusedExit.code).not.toBe(0);
  expect(refused.readOutput()).toInclude('writer lock held by another process');
  expect(epochAfterRefusal).toStrictEqual(epochBefore);

  // Process A's queue-check task goes on writing on its own thread meanwhile.
  expect(recordsAfterRefusal.filter((record) => record.thread !== 'queue-check')).toStrictEqual(
    recordsBefore.filter((record) => record.thread !== 'queue-check'),
  );

  expect(epochAfterB).toBe(2);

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

test('it refuses a second process while the first is frozen, and the first resumes after SIGCONT', async () => {
  const ctx = await setupTest();

  const processA = ctx.nixie.harness.start();

  await processA.ready;

  const epochBefore = await ctx.nixie.readWriterEpoch();

  processA.signal('SIGSTOP');

  const refused = ctx.nixie.harness.start();

  const refusedExit = await refused.exited;
  const epochAfterRefusal = await ctx.nixie.readWriterEpoch();

  processA.signal('SIGCONT');
  ctx.nixie.model.addReplies({ text: 'Hi.' });

  ignoreRejection(
    processA.request('sendMessage', { thread: 'conversation', text: 'Hello.' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await ctx.nixie.waitForRecord((record) => record.stepKey === 'conversation:1');
  await processA.kill();

  const oracle = await runOracle(ctx.nixie);

  expect(refusedExit.code).not.toBe(0);
  expect(refused.readOutput()).toInclude('writer lock held by another process');
  expect(epochAfterRefusal).toStrictEqual(epochBefore);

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

test('it refuses a restore while the first process holds the writer lock, and leaves the data whole', async () => {
  const ctx = await setupTest();

  const processA = ctx.nixie.harness.start();

  await processA.ready;

  await ctx.nixie.waitForQueueCheck();

  const target = join(ctx.nixie.directory, 'backup');

  const backup = await runHostCommand(ctx.nixie.configPath, ['backup', '--to', target]);

  ctx.nixie.model.addReplies({ text: 'Hi.' });

  ignoreRejection(
    processA.request('sendMessage', { thread: 'conversation', text: 'Hello.' }),
    'a failed send never starts the turn that the test waits for',
  );

  await ctx.nixie.waitForRecord((record) => record.stepKey === 'conversation:1');

  const epochBefore = await ctx.nixie.readWriterEpoch();
  const recordsBefore = await ctx.nixie.readRecords();

  const restore = await runHostCommand(ctx.nixie.configPath, [
    'restore',
    '--from',
    target,
    '--yes',
  ]);

  const epochAfter = await ctx.nixie.readWriterEpoch();
  const recordsAfter = await ctx.nixie.readRecords();
  const marker = await Bun.file(join(ctx.nixie.dataDir, 'restore-incomplete')).exists();

  ctx.nixie.model.addReplies({ text: 'Still here.' });

  ignoreRejection(
    processA.request('sendMessage', { thread: 'conversation', text: 'Are you there?' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await ctx.nixie.waitForRecord((record) => record.stepKey === 'conversation:2');
  await processA.kill();

  const oracle = await runOracle(ctx.nixie);

  expect(backup.exitCode).toBe(0);
  expect(restore.exitCode).toBe(1);
  expect(restore.stdout).toInclude('another nixie process holds the data directory');
  expect(marker).toBeFalse();
  expect(epochAfter).toStrictEqual(epochBefore);

  // Process A's queue-check task goes on writing on its own thread meanwhile.
  expect(recordsAfter.filter((record) => record.thread !== 'queue-check')).toStrictEqual(
    recordsBefore.filter((record) => record.thread !== 'queue-check'),
  );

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
