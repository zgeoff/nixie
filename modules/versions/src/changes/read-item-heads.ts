import invariant from 'tiny-invariant';
import { readChangedSeqs } from '../tables/read-changed-seqs.ts';
import { readFlagNames } from '../tables/read-flag-names.ts';
import { readItemRows } from '../tables/read-item-rows.ts';
import type { VersionsContext, VersionsReader } from '../tx/types.ts';
import type { ItemHead, ListFilter } from '../types.ts';

// Lists items without opening a body, the most recently changed first.
export async function readItemHeads<Body>(
  reader: VersionsReader,
  context: VersionsContext<Body>,
  filter: ListFilter,
): Promise<readonly ItemHead[]> {
  const rows = await readItemRows(reader.db, context.names, {
    state: filter.state ?? 'active',
    flag: filter.flag ?? null,
    limit: filter.limit ?? null,
    after:
      filter.after === undefined
        ? null
        : { changedAtMs: filter.after.changedAtMs, itemID: filter.after.item.id },
  });

  const itemIDs = rows.map((row) => row.item_id);

  const flags = await readFlagNames(reader.db, context.names, itemIDs);
  const changedSeqs = await readChangedSeqs(reader.db, context.names, itemIDs);

  return rows.map((row) => {
    const changedSeq = changedSeqs.get(row.item_id);

    invariant(changedSeq !== undefined, 'each item has the change that wrote it');

    return {
      item: { type: context.subjectType, id: row.item_id },
      shortID: row.short_id,
      version: row.version,
      firstVersion: row.first_version,
      state: row.is_retired === 1 ? 'retired' : 'active',
      flags: flags.get(row.item_id) ?? [],
      createdAtMs: row.created_at_ms,
      changedAtMs: row.changed_at_ms,
      changedSeq,
    };
  });
}
