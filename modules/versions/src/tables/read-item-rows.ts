import type { FlagRow, ItemRow, TableNames } from '../types.ts';
import { toTableReader } from './to-table-reader.ts';

export interface ItemRowsQuery {
  readonly state: 'active' | 'retired' | 'any';
  readonly flag: string | null;
  readonly limit: number | null;
  readonly after: { readonly changedAtMs: number; readonly itemID: string } | null;
}

// Items that are not forgotten, the most recently changed first, ties by item ID.
export function readItemRows(
  db: object,
  names: TableNames,
  query: ItemRowsQuery,
): Promise<readonly ItemRow[]> {
  let select = toTableReader<ItemRow>(db)
    .selectFrom(names.items)
    .selectAll()
    .where('is_forgotten', '=', 0)
    .orderBy('changed_at_ms', 'desc')
    .orderBy('item_id', 'desc');

  if (query.state !== 'any') {
    const isRetired = query.state === 'retired' ? 1 : 0;

    select = select.where('is_retired', '=', isRetired);
  }

  if (query.flag !== null) {
    const flagged = toTableReader<FlagRow>(db)
      .selectFrom(names.flags)
      .select('item_id')
      .where('flag', '=', query.flag);

    select = select.where('item_id', 'in', flagged);
  }

  const after = query.after;

  if (after !== null) {
    select = select.where((eb) =>
      eb.or([
        eb('changed_at_ms', '<', after.changedAtMs),
        eb.and([eb('changed_at_ms', '=', after.changedAtMs), eb('item_id', '<', after.itemID)]),
      ]),
    );
  }

  if (query.limit !== null) {
    select = select.limit(query.limit);
  }

  return select.execute();
}
