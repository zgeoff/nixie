import type { ReadTx } from '@heynixie/kernel';
import type { MemoryScope } from '../../types.ts';

// Every change of one item, oldest first, as the versions helpers keep them.
export function readItemChanges(tx: ReadTx<MemoryScope>, itemID: string) {
  return tx.db
    .selectFrom('memory_item_changes')
    .selectAll()
    .where('item_id', '=', itemID)
    .orderBy('seq')
    .execute();
}
