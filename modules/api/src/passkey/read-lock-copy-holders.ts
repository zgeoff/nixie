import type { Kysely } from 'kysely';
import type { APITables } from '../types';

// The credential of each passkey that holds a copy of the vault's lock private key
export async function readLockCopyHolders(db: Kysely<unknown>): Promise<ReadonlySet<string>> {
  const rows = await db
    .$extendTables<APITables>()
    .selectFrom('vault_lock_copies')
    .select('credential_id')
    .execute();

  return new Set(rows.map((row) => row.credential_id));
}
