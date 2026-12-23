import type { Store } from '@heynixie/storage';
import { removeUpgradeKeys } from './remove-upgrade-keys.ts';
import { writeUpgradeCopy } from './write-upgrade-copy.ts';
import type { UpgradeCopyRequest } from './write-upgrade-copy.ts';

export interface UpgradeCopy {
  // Copies the store beside itself. Call it before an upgrade changes the store.
  readonly before: () => Promise<void>;

  // Takes the keys out of each upgrade copy, so a forget from then on reaches it. Call it at every
  // good start.
  readonly end: () => Promise<void>;
}

export function createUpgradeCopy(store: Store, request: UpgradeCopyRequest): UpgradeCopy {
  return {
    before: () => writeUpgradeCopy(store, request),
    end: () => {
      removeUpgradeKeys(request.dataPath);

      return Promise.resolve();
    },
  };
}
