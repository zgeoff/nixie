import type { VaultRowReader, VaultTables } from '../types';

// How many pending entries went past `pending_notice_after` with no sign-in, which a notice counts
// beside the other items that wait for the user
export async function readUnsettledCount(reader: VaultRowReader): Promise<number> {
  const rows = await reader
    .$extendTables<VaultTables>()
    .selectFrom('vault_entries')
    .select('entry_id')
    .where('state', '=', 'pending')
    .where('is_noticed', '=', 1)
    .execute();

  return rows.length;
}
