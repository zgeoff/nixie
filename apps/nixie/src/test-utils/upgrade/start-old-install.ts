import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { manualClock } from '@heynixie/kernel/test-utils';
import { systemIDs } from '../../start/system-ids.ts';
import { startUpgradeNixie } from './start-upgrade-nixie.ts';
import type { OldInstall } from './write-old-install.ts';

// Starts the current nixie on the store an old installation left, at the time it stopped, with a
// model that answers only what the caller queues. The IDs are random, so none collides with one the
// old installation drew. The caller stops it.
export async function startOldInstall(old: Pick<OldInstall, 'store' | 'stoppedAtMs'>) {
  const clock = manualClock(old.stoppedAtMs);
  const scripted = buildScriptedProvider();

  const upgrade = await startUpgradeNixie({
    store: old.store,
    clock,
    ids: systemIDs,
    provider: scripted.provider,
  });

  return { ...upgrade, clock, scripted };
}
