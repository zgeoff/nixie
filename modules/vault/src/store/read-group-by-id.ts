import type { VaultRowReader, VaultTables } from '../types';

export function readGroupByID(reader: VaultRowReader, groupID: string) {
  return reader
    .$extendTables<VaultTables>()
    .selectFrom('vault_groups')
    .selectAll()
    .where('group_id', '=', groupID)
    .executeTakeFirst();
}
