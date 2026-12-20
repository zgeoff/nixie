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

test('it wakes a task pool slot at once when one paused task resumes', async () => {
  const ctx = await startTaskPoolHost();

  await ctx.pauseTask();

  await waitForQuiet();

  const listedBefore = ctx.readListedAtMs().length;

  const resumed = await ctx.resumeTask();

  await waitForQuiet();

  expect({ resumed, listed: ctx.readListedAtMs().slice(listedBefore) }).toStrictEqual({
    resumed: { kind: 'done', value: null, actionID: expect.any(String), sources: [] },
    listed: [0],
  });
});

test('it leaves a task pool slot asleep until its back-off after a commit that touches no task', async () => {
  const ctx = await startTaskPoolHost();

  const listedBefore = ctx.readListedAtMs().length;

  await ctx.weed();
  await ctx.advance(500);

  expect(ctx.readListedAtMs().slice(listedBefore)).toStrictEqual([500]);
});
