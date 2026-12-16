import type { WriteTx } from '@heynixie/core';
import { parseItemRow } from '../state/parse-item-row.ts';
import type { ItemRow } from '../types.ts';

// The item that an item ID or a short ID names, in any state.
export function readItem(tx: WriteTx, item: string): ItemRow | undefined {
  const row = tx.get(
    'SELECT * FROM memory_items WHERE item_id = ? OR short_id = ? LIMIT 1',
    item,
    item.toLowerCase(),
  );

  return row === undefined ? undefined : parseItemRow(row);
}
