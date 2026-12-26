import type { Entry, VaultReadTx } from '../types.ts';
import { parseEntryRow } from './parse-entry-row.ts';

// The entry as it stands, or null for one that is unknown or forgotten.
export async function readEntry(
  tx: Pick<VaultReadTx, 'db'>,
  entryID: string,
): Promise<Entry | null> {
  const row = await tx.db
    .selectFrom('vault_entries')
    .selectAll()
    .where('entry_id', '=', entryID)
    .where('is_forgotten', '=', 0)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const sites = await tx.db
    .selectFrom('vault_entry_sites')
    .select('site')
    .where('entry_id', '=', entryID)
    .orderBy('place')
    .execute();

  return parseEntryRow(row, sites);
}
