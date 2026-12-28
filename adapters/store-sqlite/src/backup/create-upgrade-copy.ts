import type { UpgradeRefusal } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { readStoreNames } from './read-store-names.ts';
import { removeUpgradeKeys } from './remove-upgrade-keys.ts';
import type { UpgradeCopyRequest } from './types.ts';
import { writeUpgradeCopy } from './write-upgrade-copy.ts';

export interface UpgradeCopy {
  // Copies the store beside itself, or refuses when there is no room. Call it before an upgrade changes
  // the store.
  readonly before: () => Promise<UpgradeRefusal | null>;

  // Takes the keys out of each upgrade copy, so a forget from then on reaches it. Call it at every
  // good start.
  readonly end: () => Promise<void>;
}

export function createUpgradeCopy(store: Store, request: UpgradeCopyRequest): UpgradeCopy {
  // Read once, while the store is newly opened: a symlink moved to another store during the start
  // would lead the clean-up to that store's copies.
  const storeNames = readStoreNames(request.dataPath);

  return {
    before: () => writeUpgradeCopy(store, request),
    end: () => {
      removeUpgradeKeys(storeNames);

      return Promise.resolve();
    },
  };
}
