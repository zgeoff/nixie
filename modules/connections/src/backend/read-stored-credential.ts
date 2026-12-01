import type { StoredInfo, StoredSecret } from '@heynixie/credentials';
import { readRecordKeys } from '@heynixie/log/records';
import type { ConnectionTables } from '../types';
import type { BackendContext } from './backend-context';
import { openValue } from './seal-value';

// The key stored under the name, or null when none is stored or its key is gone or unreadable.
export async function readStoredCredential(
  context: BackendContext,
  name: string,
): Promise<StoredSecret | null> {
  const row = await context.log.writer.db
    .$extendTables<ConnectionTables>()
    .selectFrom('stored_credentials')
    .selectAll()
    .where('name', '=', name)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const keys = await readRecordKeys(context.log, [row.key_id]);

  const key = keys.get(row.key_id);

  if (key === undefined || key === null) {
    return null;
  }

  try {
    const value = await openValue(
      key,
      { keyID: row.key_id, table: 'stored_credentials', column: 'value_sealed' },
      row.value_sealed,
    );

    return { value, fingerprint: row.fingerprint, updatedAtMs: row.updated_at };
  } catch {
    return null;
  }
}

// What each stored key shows, in the order of the names. It opens no value.
export async function readStoredCredentialInfo(
  context: BackendContext,
): Promise<readonly StoredInfo[]> {
  const rows = await context.log.writer.db
    .$extendTables<ConnectionTables>()
    .selectFrom('stored_credentials')
    .select(['name', 'fingerprint', 'updated_at'])
    .orderBy('name')
    .execute();

  return rows.map((row) => ({
    name: row.name,
    fingerprint: row.fingerprint,
    updatedAtMs: row.updated_at,
  }));
}
