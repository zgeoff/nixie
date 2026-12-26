import { readByChunk } from '@heynixie/events';
import type { ChangeRow, TableNames } from '../types.ts';
import { toTableReader } from './to-table-reader.ts';

// The log's place of each item's last change, by item ID.
export async function readChangedSeqs(
  db: object,
  names: TableNames,
  itemIDs: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  const rows = await readByChunk(itemIDs, (chunk) =>
    toTableReader<ChangeRow>(db)
      .selectFrom(names.changes)
      .select((eb) => ['item_id', eb.fn.max<number>('seq').as('changed_seq')])
      .where('item_id', 'in', chunk)
      .groupBy('item_id')
      .execute(),
  );

  return new Map(rows.map((row) => [row.item_id, row.changed_seq]));
}
