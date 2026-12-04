import type { RevokeGuard } from '@heynixie/api';
import type { VaultTables } from '../types';

// The vault's claim on a passkey while the vault is off. Locked entries stay on disk, and nothing
// runs that could remove a copy's key, so a passkey that holds any copy of an entry that is not
// forgotten stays live until the vault is on again.
export function makeVaultOffRevokeGuard(): RevokeGuard {
  return {
    probeNeeded: async (tx, credentialID) => {
      const held = await tx
        .$extendTables<VaultTables>()
        .selectFrom('locked_wrappers')
        .innerJoin('vault_entries', 'vault_entries.entry_id', 'locked_wrappers.entry_id')
        .select('locked_wrappers.entry_id')
        .where('locked_wrappers.credential_id', '=', credentialID)
        .where('vault_entries.state', '!=', 'forgotten')
        .executeTakeFirst();

      return held !== undefined;
    },
    release: () => Promise.resolve(settleNothing),
  };
}

function settleNothing(): Promise<void> {
  return Promise.resolve();
}
