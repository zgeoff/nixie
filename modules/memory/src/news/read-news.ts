import { field } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import type { HeldItem, Reach } from '@heynixie/versions';
import { readHeldMemory } from '../items/read-held-memory.ts';
import { readMemoryItems } from '../items/read-memory-items.ts';
import { toItemID } from '../items/to-item-id.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';
import { collectNewsChanges } from './collect-news-changes.ts';
import type { NewsItem } from './news-output.ts';

export interface NewsQuery {
  readonly threadID: string;
  readonly toldSeq: number;
  readonly reach: Reach;
}

const threadIDField = field.id('threads.thread');

// Every change to memory within reach since the thread was last told, in any other thread, on the page
// or by an end time. It opens the words of the items it names alone.
export async function readNews(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  query: NewsQuery,
): Promise<readonly NewsItem[]> {
  const held = await readHeldMemory(tx, parts, { reach: query.reach });

  const rows = await tx.db
    .selectFrom('memory_changes as made')
    .innerJoin('memory_item_changes as change', 'change.change_id', 'made.change_id')
    .innerJoin('memory_item_items as item', 'item.item_id', 'made.item_id')
    .select(['made.item_id', 'made.seq', 'made.made_by', 'made.thread_id', 'change.kind'])
    .where('made.seq', '>', query.toldSeq)
    .where('made.is_news', '=', 1)
    .where('item.is_forgotten', '=', 0)
    .orderBy('made.seq')
    .execute();

  const changes = collectNewsChanges(
    rows.filter((row) => held.has(row.item_id)),
    query.threadID,
  );

  const itemIDs = changes.map((change) => change.itemID);

  const lookups = await readMemoryItems(tx, parts, itemIDs, query.reach);
  const shortIDs = await readShortIDs(tx, itemIDs);

  const worded = changes.map((change, index): NewsItem => {
    const lookup = lookups[index];
    const found = lookup?.kind === 'found' ? lookup : null;

    return {
      itemID: toItemID(change.itemID),
      shortID: shortIDs.get(change.itemID) ?? '',
      change: change.change,
      wordsVersion: found?.facts.words_version ?? null,
      text: found?.item.body.text ?? null,
      untilMs: found?.item.body.untilMs ?? null,
      by: change.by,
      threadID: change.threadID === null ? null : threadIDField.parse(change.threadID),
    };
  });

  const items = worded.map((item, index): NewsItem => {
    const lookup = lookups[index];

    if (lookup?.kind !== 'found' || lookup.aboutName === null) {
      return item;
    }

    return Object.assign(item, { about: lookup.aboutName });
  });

  return [...items, ...(await readForgotten(tx, query.toldSeq, held))];
}

async function readShortIDs(
  tx: ReadTx<MemoryScope>,
  itemIDs: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const rows = await tx.db
    .selectFrom('memory_item_items')
    .select(['item_id', 'short_id'])
    .where('item_id', 'in', itemIDs)
    .execute();

  return new Map(rows.map((row) => [row.item_id, row.short_id]));
}

// The items that the owner forgot since. Nothing of them is left but their names.
async function readForgotten(
  tx: ReadTx<MemoryScope>,
  toldSeq: number,
  held: ReadonlyMap<string, HeldItem>,
): Promise<readonly NewsItem[]> {
  const rows = await tx.db
    .selectFrom('memory_changes as change')
    .innerJoin('memory_item_items as item', 'item.item_id', 'change.item_id')
    .select(['item.item_id', 'item.short_id'])
    .where('change.seq', '>', toldSeq)
    .where('item.is_forgotten', '=', 1)
    .where((eb) => eb.or([eb('change.made_by', '!=', 'end-time'), eb('change.is_news', '=', 1)]))
    .distinct()
    .execute();

  const known = rows.filter((row) => held.has(row.item_id));

  const items: NewsItem[] = known.map((row) => ({
    itemID: toItemID(row.item_id),
    shortID: row.short_id,
    change: 'forgotten',
    wordsVersion: null,
    text: null,
    untilMs: null,
    by: 'owner',
    threadID: null,
  }));

  return items;
}
