import type { Store } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';

// Marks a present event erased and drops its key and payload but keeps its attachment rows, as a
// damaged file could. It passes the schema's checks, which a store write can't skip.
export async function seedErasedFlag(store: Store, eventID: string): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    await db
      .updateTable('events_log')
      .set({ key_id: null, payload: null, erased: 1, erased_at_ms: 1, attachment_count: 0 })
      .where('event_id', '=', eventID)
      .execute();
  });
}
