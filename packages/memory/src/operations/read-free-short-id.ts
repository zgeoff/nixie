import type { WriteTx } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { buildShortID } from './build-short-id.ts';

// The first short ID from the item's UUID that no other item holds, forgotten items included, so a
// short ID never comes to name a different item.
export function readFreeShortID(tx: WriteTx, itemID: string): string {
  for (let offset = 0; offset < 32; offset += 1) {
    const shortID = buildShortID(itemID, offset);

    if (tx.get('SELECT 1 FROM memory_items WHERE short_id = ?', shortID) === undefined) {
      return shortID;
    }
  }

  invariant(false, `every short ID of item ${itemID} is taken`);
}
