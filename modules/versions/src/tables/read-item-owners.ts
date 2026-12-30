import { readByChunk } from '@heynixie/events';
import { SYSTEM_FLAG } from '../constants.ts';
import type { ItemOwner } from '../reach/types.ts';
import type { FlagRow, ItemRow, TableNames, VersionRow } from '../types.ts';
import { toTableReader } from './to-table-reader.ts';

interface OwnerRow {
  readonly item_id: string;
  readonly actor_id: string;
}

// Who made each item and whether it is system, by item ID, for the items given or for every item.
// A forgotten item keeps both, because the row of its first version stays.
export async function readItemOwners(
  db: object,
  names: TableNames,
  itemIDs: readonly string[] | null,
): Promise<ReadonlyMap<string, ItemOwner>> {
  const select = (chunk: readonly string[] | null) => {
    const query = toTableReader<ItemRow & VersionRow>(db)
      .selectFrom(`${names.items} as item`)
      .innerJoin(`${names.versions} as first`, (join) =>
        join
          .onRef('first.item_id', '=', 'item.item_id')
          .onRef('first.version', '=', 'item.first_version'),
      )
      .select(['item.item_id', 'first.actor_id']);

    return (chunk === null ? query : query.where('item.item_id', 'in', chunk)).execute();
  };

  const rows: readonly OwnerRow[] =
    itemIDs === null ? await select(null) : await readByChunk(itemIDs, select);

  const selectFlagged = (chunk: readonly string[] | null) => {
    const query = toTableReader<FlagRow>(db)
      .selectFrom(names.flags)
      .select('item_id')
      .where('flag', '=', SYSTEM_FLAG);

    return (chunk === null ? query : query.where('item_id', 'in', chunk)).execute();
  };

  const flagged =
    itemIDs === null ? await selectFlagged(null) : await readByChunk(itemIDs, selectFlagged);

  const system = new Set(flagged.map((row) => row.item_id));

  return new Map(
    rows.map((row) => [
      row.item_id,
      { makerActorID: row.actor_id, isSystem: system.has(row.item_id) },
    ]),
  );
}
