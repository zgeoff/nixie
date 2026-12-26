import type { Store } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';

// Cuts an event's clear fields short, as damage on disk would, so its envelope fails to open.
export async function seedDamagedClear(store: Store, eventID: string): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    await EVENTS_OWNER.toTables(tx)
      .updateTable('events_log')
      .set({ clear: '{"cut' })
      .where('event_id', '=', eventID)
      .execute();
  });
}
