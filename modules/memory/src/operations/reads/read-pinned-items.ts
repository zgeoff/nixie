import { field } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { PINNED_FLAG } from '../../constants.ts';
import { readMemoryItems } from '../../items/read-memory-items.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { MemoryScope, RecalledItem } from '../../types.ts';
import type { MemoryParts } from '../types.ts';
import { readRecalledItems } from './read-recalled-items.ts';

const pinName = z.object({ itemID: field.id('memory.item'), shortID: z.string() });

export const unreadPin = pinName.extend({ version: z.int() });

// isEnded tells a pin past its end time from one that was unpinned or retired.
export const lostPin = pinName.extend({ isEnded: z.boolean() });

export interface PinnedItems {
  // Every active pinned item before its end time, oldest first.
  readonly pinned: readonly RecalledItem[];

  // Those that would not open. They are still pinned, so nothing may say that they aren't.
  readonly unread: z.infer<typeof unreadPin>[];
}

export async function readPinnedItems(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  action: ActionOrigin,
): Promise<PinnedItems> {
  const heads = await parts.items.list(tx, { flag: PINNED_FLAG });

  const lookups = await readMemoryItems(
    tx,
    parts.items,
    heads.map((head) => head.item.id),
  );

  const current = lookups.filter(
    (lookup) =>
      lookup.kind === 'found' &&
      (lookup.item.body.untilMs === null || lookup.item.body.untilMs > tx.nowMs),
  );

  const items = await readRecalledItems(tx, parts, current, {
    action,
    includeHistory: false,
    describesSources: false,
  });

  return {
    pinned: items.toSorted(
      (left, right) =>
        left.createdAtMs - right.createdAtMs || left.itemID.localeCompare(right.itemID),
    ),
    unread: heads.flatMap((head, index) =>
      lookups[index]?.kind === 'damaged'
        ? [{ itemID: toItemID(head.item.id), shortID: head.shortID, version: head.version }]
        : [],
    ),
  };
}

// The told items that are pinned no more, apart from a forgotten one. A pin that ended keeps its flag,
// also after nixie retired the item, so its end time tells.
export async function readLostPins(
  tx: ReadTx<MemoryScope>,
  itemIDs: readonly string[],
): Promise<z.infer<typeof lostPin>[]> {
  const rows = await tx.db
    .selectFrom('memory_item_items as item')
    .innerJoin('memory_facts as facts', (join) =>
      join.onRef('facts.item_id', '=', 'item.item_id').onRef('facts.version', '=', 'item.version'),
    )
    .leftJoin('memory_item_flags as pin', (join) =>
      join.onRef('pin.item_id', '=', 'item.item_id').on('pin.flag', '=', PINNED_FLAG),
    )
    .select(['item.item_id', 'item.short_id', 'facts.until_ms', 'pin.flag'])
    .where('item.item_id', 'in', itemIDs)
    .where('item.is_forgotten', '=', 0)
    .execute();

  return rows.map((row) => ({
    itemID: toItemID(row.item_id),
    shortID: row.short_id,
    isEnded: row.flag !== null && row.until_ms !== null && row.until_ms <= tx.nowMs,
  }));
}
