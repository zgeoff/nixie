import type { ReadTx } from '@heynixie/kernel';
import type { Versioned } from '@heynixie/versions';
import { MEMORY_ITEM_TYPE } from '../constants.ts';
import type { FactsTable, MemoryScope } from '../types.ts';
import type { MemoryItems, StoredBody } from './build-memory-items.ts';

export interface FoundItem {
  readonly kind: 'found';
  readonly item: Versioned<StoredBody>;
  readonly facts: FactsTable;
  readonly createdAtMs: number;
  readonly changedAtMs: number;
}

export type ItemLookup =
  | FoundItem
  | { readonly kind: 'missing' }
  | { readonly kind: 'damaged'; readonly detail: string };

// The item at its current version with that version's clear facts. A forgotten item reads as
// missing, so a short ID never comes to name it again.
export async function readMemoryItem(
  tx: ReadTx<MemoryScope>,
  items: MemoryItems,
  itemID: string,
): Promise<ItemLookup> {
  const read = await items.read(tx, { type: MEMORY_ITEM_TYPE, id: itemID });

  if (read.kind === 'damaged') {
    return { kind: 'damaged', detail: read.detail };
  }

  if (read.kind !== 'found') {
    return { kind: 'missing' };
  }

  const facts = await tx.db
    .selectFrom('memory_facts')
    .selectAll()
    .where('item_id', '=', itemID)
    .where('version', '=', read.item.version)
    .executeTakeFirst();

  const row = await tx.db
    .selectFrom('memory_item_items')
    .select(['created_at_ms', 'changed_at_ms'])
    .where('item_id', '=', itemID)
    .executeTakeFirst();

  if (facts === undefined || row === undefined) {
    return { kind: 'damaged', detail: `item ${read.item.shortID} lacks its facts` };
  }

  return {
    kind: 'found',
    item: read.item,
    facts,
    createdAtMs: row.created_at_ms,
    changedAtMs: row.changed_at_ms,
  };
}
