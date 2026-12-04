import type { VaultRowReader, VaultTables } from '../types';

// Whether a passkey with this credential is registered and not revoked. A commit asks it inside its
// write transaction, because a revoke that landed after the tap was verified leaves the passkey
// dead, and a wrapper for it would be a copy that nothing can open.
export async function probeLiveCredential(
  reader: VaultRowReader,
  credentialID: string,
): Promise<boolean> {
  const row = await reader
    .$extendTables<VaultTables>()
    .selectFrom('passkeys')
    .select('credential_id')
    .where('credential_id', '=', credentialID)
    .where('revoked_at', 'is', null)
    .executeTakeFirst();

  return row !== undefined;
}
