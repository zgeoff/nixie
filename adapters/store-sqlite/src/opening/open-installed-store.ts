import type { Feature } from '@heynixie/kernel';
import type { Log } from '@heynixie/logger';
import { checkDataFile } from './check-data-file.ts';
import { openKeyedStore } from './open-keyed-store.ts';
import { openRootKeyRing } from './open-root-key-ring.ts';
import type { OpenedKeyedStore, StoreFiles } from './types.ts';

export interface InstalledStoreOptions {
  readonly log: Log;
  readonly features: readonly Feature[];
  readonly roles: Readonly<Record<string, string>>;
}

// Checks the data file and the root key, then opens the store and holds its writer lock, so a
// caller can refuse before it starts anything outside the store. It never creates the data file.
export function openInstalledStore(
  files: StoreFiles,
  options: InstalledStoreOptions,
): Promise<OpenedKeyedStore> {
  const issue = checkDataFile(files.dataPath);

  if (issue !== null) {
    return Promise.resolve({ kind: 'refused', ...issue });
  }

  const key = openRootKeyRing(files.rootKeyPath);

  if (key.kind === 'refused') {
    return Promise.resolve(key);
  }

  return openKeyedStore(files.dataPath, key, {
    log: options.log,
    installation: { features: options.features, roles: options.roles, keyRing: key.keyRing },
  });
}
