import type { LogTables } from '@heynixie/log/records';
import type { MemoryTables, StoreParts } from '../types';

// The time each named item was first saved, by the record that created it. An item with no row has
// no entry.
export async function readSavedTimes(
  parts: StoreParts,
  itemIDs: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  if (itemIDs.length === 0) {
    return new Map();
  }

  const rows = await parts.context.log.writer.db
    .$extendTables<MemoryTables & LogTables>()
    .selectFrom('memory_items')
    .innerJoin('records', 'records.sequence', 'memory_items.created_sequence')
    .select(['memory_items.item_id', 'records.recorded_at'])
    .where('memory_items.item_id', 'in', itemIDs)
    .where('records.sequence', '>', 0)
    .execute();

  return new Map(rows.map((row) => [row.item_id, row.recorded_at]));
}
