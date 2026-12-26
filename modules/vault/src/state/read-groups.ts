import type { Group, VaultReadTx } from '../types.ts';

// Every group, by name.
export async function readGroups(tx: Pick<VaultReadTx, 'db'>): Promise<readonly Group[]> {
  const rows = await tx.db.selectFrom('vault_groups').selectAll().orderBy('name').execute();

  return rows.map((row) => ({
    groupID: row.group_id,
    name: row.name,
    isDefault: row.is_default === 1,
  }));
}
