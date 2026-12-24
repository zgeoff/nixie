import { EVENTS_OWNER } from '@heynixie/events';
import type { Store } from '@heynixie/storage';

// Marks a projection of secrets as one that skipped an event, until a start rebuilds it.
export async function seedMarkedProjection(
  store: Pick<Store, 'withWriteTransaction'>,
  name: string,
): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    await EVENTS_OWNER.toTables(tx)
      .updateTable('events_projections')
      .set({ stale: 1 })
      .where('owner', '=', 'secrets')
      .where('name', '=', name)
      .execute();
  });
}
