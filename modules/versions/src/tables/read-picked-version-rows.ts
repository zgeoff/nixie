import { readByChunk } from '@heynixie/events';
import type { TableNames, VersionRow } from '../types.ts';
import { toTableReader } from './to-table-reader.ts';

export interface PickedVersion {
  readonly itemID: string;
  readonly version: number;
}

// The row of each version named, under its key from toVersionKey. A version the table doesn't hold
// has no entry.
export async function readPickedVersionRows(
  db: object,
  names: TableNames,
  picked: readonly PickedVersion[],
): Promise<ReadonlyMap<string, VersionRow>> {
  const distinct = new Map(picked.map((pick) => [toVersionKey(pick), pick]));

  const rows = await readByChunk([...distinct.values()], (chunk) =>
    toTableReader<VersionRow>(db)
      .selectFrom(names.versions)
      .selectAll()
      .where((where) =>
        where.or(
          chunk.map((pick) =>
            where.and([where('item_id', '=', pick.itemID), where('version', '=', pick.version)]),
          ),
        ),
      )
      .execute(),
  );

  return new Map(
    rows.map((row) => [toVersionKey({ itemID: row.item_id, version: row.version }), row]),
  );
}

export function toVersionKey(pick: PickedVersion): string {
  return JSON.stringify([pick.itemID, pick.version]);
}
