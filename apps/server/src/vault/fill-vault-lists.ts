import { entryChangeReaders } from '@heynixie/api';
import { vaultGroupNames } from '@heynixie/policy/rules';
import { probeVaultEntryChanged, readVaultGroupNames } from '@heynixie/vault';

interface VaultListsConfig {
  readonly vault?: unknown;
}

// Fills the lists that the vault adds to, and empties them when it is off. It runs before any part
// starts, because the log's projections read the lists from the first record.
export function fillVaultLists(config: VaultListsConfig): void {
  if (config.vault === undefined) {
    entryChangeReaders.set([]);
    vaultGroupNames.set(null);

    return;
  }

  entryChangeReaders.set([probeVaultEntryChanged]);
  vaultGroupNames.set(readVaultGroupNames);
}
