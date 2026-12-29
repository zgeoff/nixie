import { field } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { PINNED_FLAG } from '../../constants.ts';
import { readMemoryItems } from '../../items/read-memory-items.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { MemoryScope, RecalledItem } from '../../types.ts';
import type { MemoryParts } from '../types.ts';
import { readRecalledItems } from './read-recalled-items.ts';

export const lostPin = z.object({ itemID: field.id('memory.item'), shortID: z.string() });
export const unreadPin = lostPin.extend({ version: z.int() });

export interface PinnedItems {
  // Every active pinned item before its end time, oldest first.
  readonly pinned: readonly RecalledItem[];

  // Those that would not open. They are still pinned, so nothing may say that they aren't.
  readonly unread: z.infer<typeof unreadPin>[];
}

export async function readPinnedItems(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  action: ActionOrigin | null,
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

// The told items that are pinned no more, apart from a forgotten one.
export async function readLostPins(
  tx: ReadTx<MemoryScope>,
  itemIDs: readonly string[],
): Promise<z.infer<typeof lostPin>[]> {
  const rows = await tx.db
    .selectFrom('memory_item_items')
    .select(['item_id', 'short_id'])
    .where('item_id', 'in', itemIDs)
    .where('is_forgotten', '=', 0)
    .execute();

  return rows.map((row) => ({ itemID: toItemID(row.item_id), shortID: row.short_id }));
}
