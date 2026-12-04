import type { VaultRowReader, VaultTables } from '../types';

export function readGroupByName(reader: VaultRowReader, name: string) {
  return reader
    .$extendTables<VaultTables>()
    .selectFrom('vault_groups')
    .selectAll()
    .where('name', '=', name)
    .executeTakeFirst();
}
