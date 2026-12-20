import type { Store } from '@heynixie/storage';
import { COPY_FILES, writeStoreCopy } from '@heynixie/store-sqlite';
import { removeUpgradeKeys } from '../backup/remove-upgrade-keys.ts';
import { writeUpgradeCopy } from '../backup/write-upgrade-copy.ts';
import { openNixieHost } from './open-nixie-host.ts';
import type { NixieHostDeps, NixiePlanOptions, OpenedHost } from './open-nixie-host.ts';
import { openNixieStore } from './open-nixie-store.ts';
import type { NixieStoreConfig, NixieStoreDeps } from './open-nixie-store.ts';

export interface NixieStartConfig extends NixiePlanOptions, NixieStoreConfig {}

export interface NixieStartDeps extends NixieHostDeps, NixieStoreDeps {}

export interface NixieStartPoints {
  // Test-only: wraps the opened store, so a test can stop a start inside its upgrade.
  readonly wrap?: (store: Store) => Store;
}

// Starts the standard distribution on an installed store. A missing or empty data file, a missing
// root key and a store another host holds each refuse before any feature runs, and start never
// creates the data file. A start that upgrades the store copies it beside the data file first.
export function startNixieHost(
  config: NixieStartConfig,
  deps: NixieStartDeps,
): Promise<OpenedHost> {
  return startNixieHostAt(config, deps, {});
}

export async function startNixieHostAt(
  config: NixieStartConfig,
  deps: NixieStartDeps,
  points: NixieStartPoints,
): Promise<OpenedHost> {
  const opened = await openNixieStore(config, deps);

  if (opened.kind === 'refused') {
    return opened;
  }

  const store = points.wrap?.(opened.store) ?? opened.store;

  const started = await openNixieHost(
    store,
    {
      keyRing: opened.keyRing,
      beforeUpgrade: () =>
        writeUpgradeCopy(store, {
          dataPath: config.dataPath,
          clock: deps.clock,
          ids: deps.ids,
          writeCopy: writeStoreCopy,
          apartFile: COPY_FILES.apart,
        }),
    },
    config,
    deps,
  );

  // A good start that ran no upgrade still ends one an earlier start left, such as a killed one.
  if (started.kind === 'started') {
    removeUpgradeKeys(config.dataPath, COPY_FILES.apart);
  }

  return started;
}
