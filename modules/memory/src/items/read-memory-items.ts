import type { ReadTx } from '@heynixie/kernel';
import type { HeldItem, ItemRead, Reach, Versioned } from '@heynixie/versions';
import { MEMORY_ITEM_TYPE } from '../constants.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { FactsTable, MemoryScope } from '../types.ts';
import type { StoredBody } from './build-memory-items.ts';
import { readAboutName } from './read-about-name.ts';
import { readHeldMemory } from './read-held-memory.ts';
import { readWriterName } from './read-writer-name.ts';

export interface FoundItem {
  readonly kind: 'found';
  readonly item: Versioned<StoredBody>;
  readonly facts: FactsTable;
  readonly createdAtMs: number;
  readonly changedAtMs: number;

  // When the text or the end time was last edited.
  readonly editedAtMs: number;

  // whose it is, and whether every agent sees it
  readonly held: HeldItem;

  // the agent that a note about itself is about, when that isn't the reader
  readonly aboutName: string | null;

  // the agent that wrote the words, when that is neither the user nor the reader
  readonly writerName: string | null;
}

export type ItemLookup =
  | FoundItem
  | { readonly kind: 'missing' }
  | { readonly kind: 'damaged'; readonly detail: string };

// Each item at its current version with that version's clear facts, in the order given, in a few
// statements for them all. A forgotten item reads as missing, so a short ID never comes to name it
// again. So does an item out of the caller's reach, whose words are never opened.
export async function readMemoryItems(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items' | 'agents' | 'readAgentName'>,
  itemIDs: readonly string[],
  reach: Reach,
): Promise<readonly ItemLookup[]> {
  const held = await readHeldMemory(tx, parts, { reach, itemIDs });

  const reads = await parts.items.readMany(
    tx,
    itemIDs.filter((id) => held.has(id)).map((id) => ({ type: MEMORY_ITEM_TYPE, id })),
  );

  const readOf = new Map(
    itemIDs.filter((id) => held.has(id)).map((id, index) => [id, reads[index]]),
  );

  const foundIDs = reads.flatMap((read) => (read.kind === 'found' ? [read.item.item.id] : []));

  const rows = await readCurrentFacts(tx, foundIDs);

  const rowOf = new Map(rows.map((row) => [row.item_id, row]));

  const lookups: ItemLookup[] = [];

  for (const id of itemIDs) {
    const read = readOf.get(id);
    const owner = held.get(id);

    if (read === undefined || owner === undefined) {
      lookups.push({ kind: 'missing' });
      continue;
    }

    const lookup = toItemLookup(read, rowOf, owner);

    if (lookup.kind !== 'found') {
      lookups.push(lookup);
      continue;
    }

    const aboutName = await readAboutName(tx, parts, lookup.item.body.subject, owner);

    const writerName = await readWriterName(tx, parts, {
      reach,
      isByOwner: lookup.facts.is_by_owner === 1,
      actorID: rowOf.get(id)?.words_actor_id ?? null,
    });

    lookups.push({ ...lookup, aboutName, writerName });
  }

  return lookups;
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
    .leftJoin('memory_item_versions as words', (join) =>
      join
        .onRef('words.item_id', '=', 'memory_facts.item_id')
        .onRef('words.version', '=', 'memory_facts.words_version'),
    )
    .selectAll('memory_facts')
    .select([
      'memory_item_items.created_at_ms',
      'memory_item_items.changed_at_ms',
      'memory_item_versions.at_ms',
      'words.actor_id as words_actor_id',
    ])
    .where('memory_facts.item_id', 'in', itemIDs)
    .execute();
}

type CurrentFacts = Awaited<ReturnType<typeof readCurrentFacts>>[number];

function toItemLookup(
  read: ItemRead<StoredBody>,
  rowOf: ReadonlyMap<string, CurrentFacts>,
  held: HeldItem,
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

  const {
    created_at_ms: createdAtMs,
    changed_at_ms: changedAtMs,
    at_ms: atMs,
    words_actor_id: _wordsActorID,
    ...facts
  } = row;

  // An imported item may not have brought the version of its last edit.
  const editedAtMs = atMs ?? createdAtMs;

  return {
    kind: 'found',
    item: read.item,
    facts,
    createdAtMs,
    changedAtMs,
    editedAtMs,
    held,
    aboutName: null,
    writerName: null,
  };
}
