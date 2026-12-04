import type { VaultRowReader, VaultTables } from '../types';

// The short ID of each live group that holds one of the names, by name. A name that no group holds
// is left out.
export async function readGroupShortIDs(
  reader: VaultRowReader,
  names: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (names.length === 0) {
    return new Map();
  }

  const rows = await reader
    .$extendTables<VaultTables>()
    .selectFrom('vault_groups')
    .select(['name', 'short_id'])
    .where('name', 'in', names)
    .execute();

  return new Map(rows.map((row) => [row.name, row.short_id]));
}
