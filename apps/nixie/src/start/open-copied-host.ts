import type { KeyRing } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { COPY_FILES, writeStoreCopy } from '@heynixie/store-sqlite';
import { removeUpgradeKeys } from '../backup/remove-upgrade-keys.ts';
import { writeUpgradeCopy } from '../backup/write-upgrade-copy.ts';
import { openNixieHost } from './open-nixie-host.ts';
import type { NixieHostDeps, NixiePlanOptions, OpenedHost } from './open-nixie-host.ts';

export interface CopiedHostConfig extends NixiePlanOptions {
  readonly dataPath: string;
}

// Starts the standard distribution's host on a store that is open and locked, as every start does.
// An upgrade copies the store beside the data file first, and a good start takes the keys out of
// every copy, so a forget from then on reaches it.
export function openCopiedHost(
  store: Store,
  keyRing: KeyRing,
  config: CopiedHostConfig,
  deps: NixieHostDeps,
): Promise<OpenedHost> {
  return openNixieHost(
    store,
    {
      keyRing,
      beforeUpgrade: () =>
        writeUpgradeCopy(store, {
          dataPath: config.dataPath,
          clock: deps.clock,
          ids: deps.ids,
          writeCopy: writeStoreCopy,
          apartFile: COPY_FILES.apart,
        }),
      endUpgrade: () => {
        removeUpgradeKeys(config.dataPath, COPY_FILES.apart);

        return Promise.resolve();
      },
    },
    config,
    deps,
  );
}
