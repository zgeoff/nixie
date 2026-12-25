import { EVENTS_OWNER } from '@heynixie/events';
import type { Store } from '@heynixie/storage';
import invariant from 'tiny-invariant';

// Marks a projection of spending as one that skipped an event, as a store is after a fault in it.
export async function seedSkippedEvent(store: Store, projection: string): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    const marked = await EVENTS_OWNER.toTables(tx)
      .updateTable('events_projections')
      .set({ stale: 1 })
      .where('owner', '=', 'spending')
      .where('name', '=', projection)
      .executeTakeFirst();

    invariant(marked.numUpdatedRows === 1n, `spending has a projection ${projection}`);
  });
}
