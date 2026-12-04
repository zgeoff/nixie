import type { VaultRowReader, VaultTables } from '../types';

export function readEntryByAccount(reader: VaultRowReader, account: string) {
  return reader
    .$extendTables<VaultTables>()
    .selectFrom('vault_entries')
    .selectAll()
    .where('account', '=', account)
    .executeTakeFirst();
}
