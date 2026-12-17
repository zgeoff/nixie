import type { ChangeRow, TableNames } from '../types.ts';
import { toTableReader } from './to-table-reader.ts';

export function readChangeRows(
  db: object,
  names: TableNames,
  itemID: string,
): Promise<readonly ChangeRow[]> {
  return toTableReader<ChangeRow>(db)
    .selectFrom(names.changes)
    .selectAll()
    .where('item_id', '=', itemID)
    .orderBy('seq')
    .execute();
}
