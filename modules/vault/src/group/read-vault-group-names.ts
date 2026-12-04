import type { VaultRowReader, VaultTables } from '../types';

// The name of each live group by its short ID, which a rule stores and a card shows by name
export async function readVaultGroupNames(
  reader: VaultRowReader,
): Promise<ReadonlyMap<string, string>> {
  const rows = await reader
    .$extendTables<VaultTables>()
    .selectFrom('vault_groups')
    .select(['short_id', 'name'])
    .execute();

  return new Map(rows.map((row) => [row.short_id, row.name]));
}
