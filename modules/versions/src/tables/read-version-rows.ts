import type { TableNames, VersionRow } from '../types.ts';
import { toTableReader } from './to-table-reader.ts';

export function readVersionRows(
  db: object,
  names: TableNames,
  itemID: string,
): Promise<readonly VersionRow[]> {
  return toTableReader<VersionRow>(db)
    .selectFrom(names.versions)
    .selectAll()
    .where('item_id', '=', itemID)
    .orderBy('version')
    .execute();
}
