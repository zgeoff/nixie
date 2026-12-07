import type { VaultRowReader, VaultTables } from '../types';

// The lock copy of each passkey that is not revoked. A copy on a revoked passkey is no copy, because
// that passkey can never answer again.
export function readLiveLockCopies(reader: VaultRowReader) {
  return reader
    .$extendTables<VaultTables>()
    .selectFrom('vault_lock_copies')
    .innerJoin('passkeys', 'passkeys.credential_id', 'vault_lock_copies.credential_id')
    .select(['vault_lock_copies.credential_id', 'vault_lock_copies.key_id'])
    .where('passkeys.revoked_at', 'is', null)
    .orderBy('vault_lock_copies.credential_id')
    .execute();
}
