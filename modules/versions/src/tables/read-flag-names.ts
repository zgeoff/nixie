import { readByChunk } from '@heynixie/events';
import type { FlagRow, TableNames } from '../types.ts';
import { toTableReader } from './to-table-reader.ts';

// Each item's flags, by item ID, in name order.
export async function readFlagNames(
  db: object,
  names: TableNames,
  itemIDs: readonly string[],
): Promise<ReadonlyMap<string, readonly string[]>> {
  const rows = await readByChunk(itemIDs, (chunk) =>
    toTableReader<FlagRow>(db)
      .selectFrom(names.flags)
      .selectAll()
      .where('item_id', 'in', chunk)
      .orderBy('item_id')
      .orderBy('flag')
      .execute(),
  );

  const flags = new Map<string, string[]>();

  for (const row of rows) {
    flags.set(row.item_id, [...(flags.get(row.item_id) ?? []), row.flag]);
  }

  return flags;
}
