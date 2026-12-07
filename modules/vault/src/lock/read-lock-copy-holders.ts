import type { VaultRowReader, VaultTables } from '../types';

// The credential of each passkey that holds a lock copy. The rows stay while the vault is off, so
// this reads them with no running vault.
export async function readLockCopyHolders(reader: VaultRowReader): Promise<ReadonlySet<string>> {
  const rows = await reader
    .$extendTables<VaultTables>()
    .selectFrom('vault_lock_copies')
    .select('credential_id')
    .execute();

  return new Set(rows.map((row) => row.credential_id));
}
