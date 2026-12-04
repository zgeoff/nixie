import type { VaultCredentialRef } from '@heynixie/credentials';
import type { Erasable, ErasureTarget } from '@heynixie/log/erasure';
import type { VaultErasureRequest } from './start-vault-erasure';
import { startVaultErasure } from './start-vault-erasure';

export interface VaultErasableOptions {
  // waits for the reads and fills in flight on the entry, which the credential store's lock holds
  readonly removeCredential: (ref: VaultCredentialRef) => Promise<void>;

  // clears the cookies and storage that the entry's origins hold in the browser profile
  readonly clearSite: (entryID: string) => Promise<void>;
}

// The entry's runner methods. The hide and the revoke each wait for the reads and fills in flight,
// and the revoke runs on every run. The revoke also clears the site's cookies and storage in the
// browser profile. The entry keeps its row, origins and username.
export function buildVaultErasable(options: VaultErasableOptions): Erasable<VaultErasureRequest> {
  const removeEntryCredential = (target: ErasureTarget) =>
    options.removeCredential({ backend: 'vault', entryID: target.targetID });

  return {
    start: (tx, request) => startVaultErasure(tx, request),
    hide: removeEntryCredential,
    revoke: async (target) => {
      await removeEntryCredential(target);

      await options.clearSite(target.targetID);
    },
    readChildren: () => Promise.resolve([]),
    toRequest: (target) => ({ entry: target.targetID }),
    cleanIndexes: () => Promise.resolve(),
  };
}
