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

  const start = (path: string) => {
    const stop = startHeartbeat({
      path,
      clock,
      onError: (error) => {
        errors.push(error);
      },
    });

    onTestFinished(stop);

    return stop;
  };

  const path = join(folder, 'nixie.alive');

  return { clock, errors, folder, path, start, readText: () => Bun.file(path).text() };
}

test('it tells the next start of the time since its last write', async () => {
  const ctx = await setupTest();

  const stop = ctx.start(ctx.path);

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

  const outage = await readOutage(ctx.path, ctx.clock.now());

  expect(outage).toStrictEqual({ fromMs: Number(lastText), toMs: ctx.clock.now() });
});

test('it tells of no outage when no nixie ran before', async () => {
  const ctx = await setupTest();
  const outage = await readOutage(ctx.path, ctx.clock.now());

  expect(outage).toBeNull();
});

test('it reports a write that failed, and writes again at the next one', async () => {
  const ctx = await setupTest();

  ctx.start(join(ctx.folder, 'gone', 'nixie.alive'));

  await waitFor(() => {
    ctx.clock.advance(30_000);

    expect(ctx.errors.length).toBeGreaterThan(1);
  });
});
