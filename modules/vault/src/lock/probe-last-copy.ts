import type { Transaction } from 'kysely';
import type { VaultTables } from '../types';

// Whether the credential holds the only live copy of an entry that is not forgotten. A copy on a
// revoked passkey is no copy, because that passkey can never answer again.
export async function probeLastCopy(
  tx: Transaction<unknown>,
  credentialID: string,
): Promise<boolean> {
  const tables = tx.$extendTables<VaultTables>();

  const held = await tables
    .selectFrom('locked_wrappers')
    .innerJoin('vault_entries', 'vault_entries.entry_id', 'locked_wrappers.entry_id')
    .select('locked_wrappers.entry_id')
    .where('locked_wrappers.credential_id', '=', credentialID)
    .where('vault_entries.state', '!=', 'forgotten')
    .execute();

  for (const copy of held) {
    const others = await tables
      .selectFrom('locked_wrappers')
      .innerJoin('passkeys', 'passkeys.credential_id', 'locked_wrappers.credential_id')
      .select('locked_wrappers.credential_id')
      .where('locked_wrappers.entry_id', '=', copy.entry_id)
      .where('locked_wrappers.credential_id', '!=', credentialID)
      .where('passkeys.revoked_at', 'is', null)
      .executeTakeFirst();

    if (others === undefined) {
      return true;
    }
  }

  return false;
}
