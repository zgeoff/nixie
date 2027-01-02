import { toTableReader } from '../tables/to-table-reader.ts';
import type { VersionsWriter } from '../tx/types.ts';
import type { ChangeRow, FlagRow, ItemRow, TableNames } from '../types.ts';

// An upgrade marks older items through the log without opening their bodies or rewriting a version.
export async function writeFlagsBefore(
  writer: VersionsWriter,
  names: TableNames,
  flag: string,
  beforeSeq: number,
): Promise<void> {
  const rows = await toTableReader<ItemRow & ChangeRow & FlagRow>(writer.db)
    .selectFrom(`${names.changes} as first`)
    .innerJoin(`${names.items} as item`, 'item.item_id', 'first.item_id')
    .leftJoin(`${names.flags} as marked`, (join) =>
      join.onRef('marked.item_id', '=', 'item.item_id').on('marked.flag', '=', flag),
    )
    .select(['item.item_id', 'item.version'])
    .where('first.kind', '=', 'write')
    .where('first.seq', '<', beforeSeq)
    .where('item.is_forgotten', '=', 0)
    .where('marked.item_id', 'is', null)
    .orderBy('first.seq')
    .execute();

  for (const row of rows) {
    await writer.appendChange({
      change: 'flag',
      itemID: row.item_id,
      version: row.version,
      body: null,
      flag: { name: flag, on: true },
      undoes: null,
      clear: {},
    });
  }
}
