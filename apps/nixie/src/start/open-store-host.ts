import { createStageCleanup } from '@heynixie/store-sqlite';
import type { ExportPlaces, StoreFiles } from '@heynixie/store-sqlite';
import { buildStoreOpening } from './build-store-opening.ts';
import { openNixieHost } from './open-nixie-host.ts';
import type { NixieHostDeps, NixiePlanOptions, OpenedHost } from './open-nixie-host.ts';
import type { HeldStore } from './types.ts';

export type StoreHostConfig = NixiePlanOptions &
  ExportPlaces &
  Partial<Pick<StoreFiles, 'rootKeyPath'>>;

// Starts the standard distribution's host on a store that is open and locked. A good start clears
// what a cut restore left beside the store.
export async function openStoreHost(
  held: HeldStore,
  config: StoreHostConfig,
  deps: NixieHostDeps,
): Promise<OpenedHost> {
  const clearStages = createStageCleanup(
    config.dataPath,
    [config.filesDir, config.webDir, config.rootKeyPath ?? null],
    deps.log,
  );

  const hosted = await openNixieHost(
    held.store,
    buildStoreOpening(held, config, deps),
    config,
    deps,
  );

  if (hosted.kind === 'started') {
    clearStages();
  }

  return hosted;
}
