import type { ReadTx } from '@heynixie/kernel';
import type { MemoryScope, UsageTable } from '../types.ts';

export async function readUsage(
  tx: ReadTx<MemoryScope>,
  itemIDs: readonly string[],
): Promise<ReadonlyMap<string, UsageTable>> {
  const rows = await tx.db
    .selectFrom('memory_usage')
    .selectAll()
    .where('item_id', 'in', itemIDs)
    .execute();

  return new Map(rows.map((row) => [row.item_id, row]));
}
