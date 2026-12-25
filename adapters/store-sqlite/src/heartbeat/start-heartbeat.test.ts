import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manualClock } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import { readOutage } from './read-outage.ts';
import { startHeartbeat } from './start-heartbeat.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-heartbeat-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const clock = manualClock(1_000_000);
  const errors: unknown[] = [];

  const start = (dataPath: string) => {
    const stop = startHeartbeat({
      dataPath,
      clock,
      onError: (error) => {
        errors.push(error);
      },
    });

    onTestFinished(stop);

    return stop;
  };

  const dataPath = join(folder, 'nixie.db');

  return {
    clock,
    errors,
    folder,
    dataPath,
    start,
    readText: () => Bun.file(`${dataPath}.alive`).text(),
  };
}

test('it tells the next start of the time since its last write', async () => {
  const ctx = await setupTest();

  const stop = ctx.start(ctx.dataPath);

  await waitFor(async () => {
    const text = await ctx.readText();

    expect(text).toBe('1000000');
  });

  await waitFor(async () => {
    ctx.clock.advance(30_000);

    const text = await ctx.readText();

    expect(text).not.toBe('1000000');
  });

  await stop();

  const lastText = await ctx.readText();

  ctx.clock.advance(20 * 60_000);

  const outage = await readOutage(ctx.dataPath, ctx.clock.now(), 10 * 60_000);

  expect(outage).toStrictEqual({ fromMs: Number(lastText), toMs: ctx.clock.now() });
});

test('it tells of no outage when no nixie ran before', async () => {
  const ctx = await setupTest();
  const outage = await readOutage(ctx.dataPath, ctx.clock.now(), 10 * 60_000);

  expect(outage).toBeNull();
});

test('it reports a write that failed, and writes again at the next one', async () => {
  const ctx = await setupTest();

  ctx.start(join(ctx.folder, 'gone', 'nixie.db'));

  await waitFor(() => {
    ctx.clock.advance(30_000);

    expect(ctx.errors.length).toBeGreaterThan(1);
  });
});
