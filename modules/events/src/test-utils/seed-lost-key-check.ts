import type { Store } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';

// Deletes the row that records which key ring the log is bound to, as a damaged file could.
export async function seedLostKeyCheck(store: Store): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    await db.deleteFrom('events_key_check').execute();
  });
}
