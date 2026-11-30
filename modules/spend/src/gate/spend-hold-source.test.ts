import { expect, onTestFinished, test } from 'bun:test';
import { pauseNixieInTransaction } from '@heynixie/log/pause';
import { withWriteTransaction } from '@heynixie/log/records';
import { holdSources, readTaskGate } from '@heynixie/tasks/task';
import { buildSpendSeeder } from '../test-utils/build-spend-seeder';
import { startTestSpend } from '../test-utils/start-test-spend';
import { spendHoldSource } from './spend-hold-source';

async function setupTest() {
  holdSources.set([spendHoldSource]);

  onTestFinished(() => {
    holdSources.set([]);
  });

  const spend = await startTestSpend();

  return { ...spend, seed: buildSpendSeeder(spend.context) };
}

test('it holds a task while the spending stop stands, and reads the time of the stop', async () => {
  const ctx = await setupTest();

  await ctx.seed.stop();

  const gate = await readTaskGate(ctx.writer.db, 'task-a');

  expect(gate).toStrictEqual({ open: false, reason: 'spend', since: ctx.clock.now() });
});

test('it holds a task that nixie lets through its pause, ahead of the pause', async () => {
  const ctx = await setupTest();

  await withWriteTransaction(ctx.writer, (tx) =>
    pauseNixieInTransaction(tx, ctx.log, {
      cause: 'owner',
      recoveryID: null,
      by: 'session-a',
      definitions: ctx.context.definitions(),
    }),
  );

  await ctx.seed.stop();

  const gate = await readTaskGate(ctx.writer.db, 'task-a');

  expect(gate).toMatchObject({ open: false, reason: 'spend' });
});

test('it leaves a task open once the stop clears', async () => {
  const ctx = await setupTest();

  await ctx.seed.stop();
  await ctx.seed.stopCleared();

  const gate = await readTaskGate(ctx.writer.db, 'task-a');

  expect(gate).toStrictEqual({ open: true });
});
