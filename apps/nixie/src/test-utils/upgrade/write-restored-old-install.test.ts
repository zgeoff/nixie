import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { manualClock } from '@heynixie/kernel/test-utils';
import { STORY_START_MS } from '../../saved-stores/test-utils/constants.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { createTestStack } from '../create-test-stack.ts';
import { startUpgradeNixie } from './start-upgrade-nixie.ts';
import { writeOldStore } from './write-old-store.ts';
import { writeRestoredOldInstall } from './write-restored-old-install.ts';

async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-old-restore-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const store = await writeOldStore(folder);

  return {
    store,
    backupFolder: join(folder, 'backup'),
    start: async () => {
      const started = await startUpgradeNixie({
        store,
        clock: manualClock(STORY_START_MS),
        ids: systemIDs,
        provider: buildScriptedProvider().provider,
      });

      stack.defer(started.stop);

      return started;
    },
  };
}

test('it leaves a store whose next start knows that a backup was restored', async () => {
  const ctx = await setupTest();

  await writeRestoredOldInstall(
    { store: ctx.store, stoppedAtMs: STORY_START_MS },
    ctx.backupFolder,
  );

  const started = await ctx.start();

  expect(started.nixie.host.restoredFrom).not.toBeNull();
});
