import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { readTestProjectionDrift } from '@heynixie/log/test-utils';
import { startTestCalls } from '../test-utils';
import { readDoNotDisturb } from './read-do-not-disturb';
import { writeDoNotDisturb } from './write-do-not-disturb';

async function setupTest() {
  const ctx = await startTestCalls();

  return { ...ctx, readSetting: () => readDoNotDisturb(ctx.writer.db) };
}

test('#readDoNotDisturb reads off before the user sets it', async () => {
  const ctx = await setupTest();
  const isOn = await ctx.readSetting();

  expect(isOn).toBe(false);
});

test('#writeDoNotDisturb turns the setting on', async () => {
  const ctx = await setupTest();

  await writeDoNotDisturb(ctx.context, true);

  const isOn = await ctx.readSetting();

  expect(isOn).toBe(true);
});

test('#writeDoNotDisturb turns the setting off again', async () => {
  const ctx = await setupTest();

  await writeDoNotDisturb(ctx.context, true);
  await writeDoNotDisturb(ctx.context, false);

  const isOn = await ctx.readSetting();

  expect(isOn).toBe(false);
});

test('#writeDoNotDisturb records the setting on no thread', async () => {
  const ctx = await setupTest();

  await writeDoNotDisturb(ctx.context, true);

  const found = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['call.do_not_disturb_set'],
  });

  expect(found.map((entry) => [entry.record.thread, entry.record.payload])).toStrictEqual([
    [null, { on: true }],
  ]);
});

test('#writeDoNotDisturb leaves a setting that a rebuild from the log brings back', async () => {
  const ctx = await setupTest();

  await writeDoNotDisturb(ctx.context, true);

  const drift = await readTestProjectionDrift(ctx.log);

  expect(drift).toStrictEqual([]);
});
