import type { ReadTx } from '@heynixie/kernel';
import type { ItemRead, Versioned } from '@heynixie/versions';
import { MEMORY_ITEM_TYPE } from '../constants.ts';
import type { FactsTable, MemoryScope } from '../types.ts';
import type { MemoryItems, StoredBody } from './build-memory-items.ts';

export interface FoundItem {
  readonly kind: 'found';
  readonly item: Versioned<StoredBody>;
  readonly facts: FactsTable;
  readonly createdAtMs: number;
  readonly changedAtMs: number;

  // When the text or the end time was last edited.
  readonly editedAtMs: number;
}

export type ItemLookup =
  | FoundItem
  | { readonly kind: 'missing' }
  | { readonly kind: 'damaged'; readonly detail: string };

// Each item at its current version with that version's clear facts, in the order given, in a few
// statements for them all. A forgotten item reads as missing, so a short ID never comes to name it
// again.
export async function readMemoryItems(
  tx: ReadTx<MemoryScope>,
  items: MemoryItems,
  itemIDs: readonly string[],
): Promise<readonly ItemLookup[]> {
  const reads = await items.readMany(
    tx,
    itemIDs.map((id) => ({ type: MEMORY_ITEM_TYPE, id })),
  );

  const foundIDs = reads.flatMap((read) => (read.kind === 'found' ? [read.item.item.id] : []));

  const rows = await readCurrentFacts(tx, foundIDs);

  const rowOf = new Map(rows.map((row) => [row.item_id, row]));

  return reads.map((read) => toItemLookup(read, rowOf));
}

function readCurrentFacts(tx: ReadTx<MemoryScope>, itemIDs: readonly string[]) {
  return tx.db
    .selectFrom('memory_facts')
    .innerJoin('memory_item_items', (join) =>
      join
        .onRef('memory_item_items.item_id', '=', 'memory_facts.item_id')
        .onRef('memory_item_items.version', '=', 'memory_facts.version'),
    )
    .leftJoin('memory_item_versions', (join) =>
      join
        .onRef('memory_item_versions.item_id', '=', 'memory_facts.item_id')
        .onRef('memory_item_versions.version', '=', 'memory_facts.edited_version'),
    )
    .selectAll('memory_facts')
    .select([
      'memory_item_items.created_at_ms',
      'memory_item_items.changed_at_ms',
      'memory_item_versions.at_ms',
    ])
    .where('memory_facts.item_id', 'in', itemIDs)
    .execute();
}

type CurrentFacts = Awaited<ReturnType<typeof readCurrentFacts>>[number];

function toItemLookup(
  read: ItemRead<StoredBody>,
  rowOf: ReadonlyMap<string, CurrentFacts>,
): ItemLookup {
  if (read.kind === 'damaged') {
    return { kind: 'damaged', detail: read.detail };
  }

  if (read.kind !== 'found') {
    return { kind: 'missing' };
  }

  const row = rowOf.get(read.item.item.id);

  if (row === undefined) {
    return { kind: 'damaged', detail: `item ${read.item.shortID} lacks its facts` };
  }

  const { created_at_ms: createdAtMs, changed_at_ms: changedAtMs, at_ms: atMs, ...facts } = row;

  // An imported item may not have brought the version of its last edit.
  const editedAtMs = atMs ?? createdAtMs;

  return { kind: 'found', item: read.item, facts, createdAtMs, changedAtMs, editedAtMs };
}
