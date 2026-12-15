import { ruleGroupNames } from '@heynixie/policy/rules';
import { freshTapChecks } from '@heynixie/proposals';
import { readVaultGroupNames } from '@heynixie/vault';

interface VaultListsConfig {
  readonly vault?: unknown;
}

// Fills the lists that the vault adds to, and empties them when it is off. It runs before any part
// starts, because the log's projections read the lists from the first record.
export function fillVaultLists(config: VaultListsConfig): void {
  if (config.vault === undefined) {
    freshTapChecks.clear();
    ruleGroupNames.set(null);

    return;
  }

  // the vault part fills this list once it starts, because the check needs the vault's service
  freshTapChecks.clear();
  ruleGroupNames.set(readVaultGroupNames);
}
