import type { VaultRowReader, VaultTables } from '../types';

export function readDefaultGroup(reader: VaultRowReader) {
  return reader
    .$extendTables<VaultTables>()
    .selectFrom('vault_groups')
    .selectAll()
    .where('is_default', '=', 1)
    .executeTakeFirst();
}
