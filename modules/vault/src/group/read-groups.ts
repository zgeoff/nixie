import type { Log } from '@heynixie/log/records';
import type { VaultTables } from '../types';

export interface ListedGroup {
  // the group's short ID, which a rule names
  readonly shortID: string;
  readonly name: string;
  readonly isDefault: boolean;
  readonly entries: number;
}

// Each live group with the entries that sit in it, a forgotten entry included
export async function readGroups(log: Pick<Log, 'writer'>): Promise<readonly ListedGroup[]> {
  const db = log.writer.db.$extendTables<VaultTables>();

  const groups = await db.selectFrom('vault_groups').selectAll().orderBy('name').execute();
  const entries = await db.selectFrom('vault_entries').select('group_id').execute();

  return groups.map((group) => ({
    shortID: group.short_id,
    name: group.name,
    isDefault: group.is_default === 1,
    entries: entries.filter((entry) => entry.group_id === group.group_id).length,
  }));
}
