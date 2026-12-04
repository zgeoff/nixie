import type { VaultRowReader, VaultTables } from '../types';

export function readGroupByShortID(reader: VaultRowReader, shortID: string) {
  return reader
    .$extendTables<VaultTables>()
    .selectFrom('vault_groups')
    .selectAll()
    .where('short_id', '=', shortID)
    .executeTakeFirst();
}
