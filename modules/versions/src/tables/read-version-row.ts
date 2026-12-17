import type { TableNames, VersionRow } from '../types.ts';
import { toTableReader } from './to-table-reader.ts';

export async function readVersionRow(
  db: object,
  names: TableNames,
  itemID: string,
  version: number,
): Promise<VersionRow | null> {
  const row = await toTableReader<VersionRow>(db)
    .selectFrom(names.versions)
    .selectAll()
    .where('item_id', '=', itemID)
    .where('version', '=', version)
    .executeTakeFirst();

  return row ?? null;
}
