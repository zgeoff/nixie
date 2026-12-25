import { field } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { MAX_NEWS_ITEMS, MEMORY_ITEM_TYPE } from '../constants.ts';
import { readMemoryItems } from '../items/read-memory-items.ts';
import { toItemID } from '../items/to-item-id.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';
import { collectNewsChanges } from './collect-news-changes.ts';
import type { NewsItem } from './news-output.ts';

export interface NewsQuery {
  readonly threadID: string;
  readonly toldSeq: number;

  // the pinned items and the pins that ended, which have a block of their own
  readonly pinnedIDs: ReadonlySet<string>;
}

export interface MemoryNews {
  readonly items: readonly NewsItem[];
  readonly leftOut: number;
}

const threadIDField = field.id('threads.thread');

// What changed in memory since the thread was last told, in any other thread, on the page or by an end
// time. It opens the words of the items it names alone.
export async function readNews(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  query: NewsQuery,
): Promise<MemoryNews> {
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

  const changes = collectNewsChanges(rows, query.threadID).filter(
    (change) => !query.pinnedIDs.has(change.itemID),
  );

  const forgotten = parts.tellsForgets ? await readForgotten(tx, query.toldSeq) : [];
  const shown = changes.slice(0, MAX_NEWS_ITEMS);

  const lookups = await readMemoryItems(
    tx,
    parts.items,
    shown.map((change) => change.itemID),
  );

  const shortIDs = await readShortIDs(
    tx,
    shown.map((change) => change.itemID),
  );

  const items = shown.map((change, index): NewsItem => {
    const lookup = lookups[index];
    const found = lookup?.kind === 'found' ? lookup : null;

    return {
      itemID: toItemID(change.itemID),
      shortID: shortIDs.get(change.itemID) ?? '',
      change: change.change,
      wordsVersion: found?.facts.words_version ?? null,
      text: found?.item.body.text ?? null,
      provenance: found?.facts.provenance ?? null,
      by: change.by,
      threadID: change.threadID === null ? null : threadIDField.parse(change.threadID),
    };
  });

  const all = [...items, ...forgotten];

  return {
    items: all.slice(0, MAX_NEWS_ITEMS),
    leftOut: changes.length + forgotten.length - Math.min(all.length, MAX_NEWS_ITEMS),
  };
}

// The items that the owner forgot since. Nothing of them is left but their names.
async function readForgotten(
  tx: ReadTx<MemoryScope>,
  toldSeq: number,
): Promise<readonly NewsItem[]> {
  const lastForgetSeq = await tx.readLastForgetSeq();

  if (lastForgetSeq <= toldSeq) {
    return [];
  }

  const rows = await tx.db
    .selectFrom('memory_item_items')
    .select(['item_id', 'short_id'])
    .where('is_forgotten', '=', 1)
    .execute();

  const items: NewsItem[] = [];

  for (const row of rows) {
    const isNew = await tx.readIsErased({ type: MEMORY_ITEM_TYPE, id: row.item_id }, toldSeq);

    if (isNew) {
      items.push({
        itemID: toItemID(row.item_id),
        shortID: row.short_id,
        change: 'forgotten',
        wordsVersion: null,
        text: null,
        provenance: null,
        by: 'owner',
        threadID: null,
      });
    }
  }

  return items;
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
