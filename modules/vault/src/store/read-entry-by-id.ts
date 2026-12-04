import type { VaultRowReader, VaultTables } from '../types';

export function readEntryByID(reader: VaultRowReader, entryID: string) {
  return reader
    .$extendTables<VaultTables>()
    .selectFrom('vault_entries')
    .selectAll()
    .where('entry_id', '=', entryID)
    .executeTakeFirst();
}
