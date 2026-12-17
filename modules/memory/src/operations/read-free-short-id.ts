import type { WriteTx } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { buildShortID } from './build-short-id.ts';

// The first short ID from the item's UUID that no other item holds, forgotten items included, so a
// short ID never comes to name a different item.
export function readFreeShortID(tx: WriteTx, itemID: string): string {
  const free = Array.from({ length: 32 }, (_unused, offset) => buildShortID(itemID, offset)).find(
    (shortID) => tx.get('SELECT 1 FROM memory_items WHERE short_id = ?', shortID) === undefined,
  );

  invariant(free !== undefined, `every short ID of item ${itemID} is taken`);

  return free;
}
