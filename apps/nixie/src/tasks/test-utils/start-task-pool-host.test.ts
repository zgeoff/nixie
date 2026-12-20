import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { startTaskPoolHost } from './start-task-pool-host.ts';

test('it wakes a task pool slot at once for a commit on a task run', async () => {
  const ctx = await startTaskPoolHost();

  const listedBefore = ctx.readListedAtMs().length;

  await ctx.meterRun();

  await waitForQuiet();

  expect(ctx.readListedAtMs().slice(listedBefore)).toStrictEqual([0]);
});

test('it leaves a task pool slot asleep until its back-off after a commit that touches no task', async () => {
  const ctx = await startTaskPoolHost();

  const listedBefore = ctx.readListedAtMs().length;

  await ctx.weed();
  await ctx.advance(500);

  expect(ctx.readListedAtMs().slice(listedBefore)).toStrictEqual([500]);
});
