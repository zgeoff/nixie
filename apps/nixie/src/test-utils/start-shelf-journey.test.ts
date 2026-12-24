import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { toSettledResult } from '@zgeoff/std';
import { buildJourneyClock } from './build-journey-clock.ts';
import { startShelfJourney } from './start-shelf-journey.ts';
import { writeInstalledStore } from './write-installed-store.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-shelf-'));

  // the store closes before its folder goes
  const opened: { stop: (() => Promise<void>) | null } = { stop: null };

  onTestFinished(async () => {
    await opened.stop?.();

    await rm(folder, { recursive: true, force: true });
  });

  const installedAtMs = Date.UTC(2026, 11, 16, 12);

  const store = await writeInstalledStore(folder, installedAtMs);

  const served = await startShelfJourney({
    store,
    webDir: null,
    clock: buildJourneyClock(installedAtMs),
  });

  opened.stop = served.stop;

  return served;
}

test('it keeps each password under a ref of its own', async () => {
  const ctx = await setupTest();
  const first = await ctx.keep('marlow-harbour-47');
  const second = await ctx.keep('tansy-gate-12');

  expect(first).not.toBe(second);
});

test('it throws how the lock ended when no locks are set up', async () => {
  const ctx = await setupTest();
  const ref = await ctx.keep('marlow-harbour-47');
  const locked = await toSettledResult(ctx.lock(ref));

  expect(locked).toStrictEqual({
    status: 'rejected',
    reason: expect.objectContaining({ message: expect.stringContaining('the lock ended') }),
  });
});
