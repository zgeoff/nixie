import type { ItemRow, TableNames } from '../types.ts';
import { toTableReader } from './to-table-reader.ts';

export async function readItemRow(
  db: object,
  names: TableNames,
  itemID: string,
): Promise<ItemRow | null> {
  const row = await toTableReader<ItemRow>(db)
    .selectFrom(names.items)
    .selectAll()
    .where('item_id', '=', itemID)
    .executeTakeFirst();

  return row ?? null;
}
