import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@zgeoff/std';
import { startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { writeFreshJourneyStore } from './write-fresh-journey-store.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-journey-store-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  return {
    writeFresh: () => writeFreshJourneyStore(folder, systemClock),
    start: async (dataPath: string, rootKeyPath: string) => {
      const started = await startNixieHost(
        { dataPath, rootKeyPath, zone: 'UTC' },
        {
          clock: systemClock,
          ids: systemIDs,
          onCommitHookError: (error: unknown) => {
            throw error;
          },
        },
      );

      if (started.kind === 'started') {
        onTestFinished(() => started.nixie.stop());
      }

      return started;
    },
  };
}

test('it installs a fresh store that the distribution starts', async () => {
  const ctx = await setupTest();
  const store = await ctx.writeFresh();
  const started = await ctx.start(store.dataPath, store.rootKeyPath);

  expect(started.kind).toBe('started');
});

test('it writes the root key of a fresh store readable by its owner alone', async () => {
  const ctx = await setupTest();
  const store = await ctx.writeFresh();
  const key = await stat(store.rootKeyPath);

  expect(key.mode & 0o777).toBe(0o600);
});
