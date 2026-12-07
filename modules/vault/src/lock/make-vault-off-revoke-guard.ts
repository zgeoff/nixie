import type { RevokeGuard } from '@heynixie/api';
import type { VaultTables } from '../types';

// The vault's claim on a passkey while the vault is off. Locked entries and lock copies stay on
// disk, and nothing runs that could remove a copy's key, so a passkey that holds a lock copy, or any
// copy of the key of an entry that is not forgotten, stays live until the vault is on again.
export function makeVaultOffRevokeGuard(): RevokeGuard {
  return {
    probeNeeded: async (tx, credentialID) => {
      const tables = tx.$extendTables<VaultTables>();

      const lockCopy = await tables
        .selectFrom('vault_lock_copies')
        .select('credential_id')
        .where('credential_id', '=', credentialID)
        .executeTakeFirst();

      if (lockCopy !== undefined) {
        return true;
      }

      const held = await tables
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
