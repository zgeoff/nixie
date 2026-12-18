import { readByChunk } from '@heynixie/events';
import type { ItemRow, TableNames } from '../types.ts';
import { toTableReader } from './to-table-reader.ts';

// Each item's row, under its item ID. An item the table doesn't hold has no entry.
export async function readItemRowsByID(
  db: object,
  names: TableNames,
  itemIDs: readonly string[],
): Promise<ReadonlyMap<string, ItemRow>> {
  const rows = await readByChunk(itemIDs, (chunk) =>
    toTableReader<ItemRow>(db)
      .selectFrom(names.items)
      .selectAll()
      .where('item_id', 'in', chunk)
      .execute(),
  );

  return new Map(rows.map((row) => [row.item_id, row]));
}
