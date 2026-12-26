import type { Store } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';

// Leaves every projection due for a rebuild at the next sync, as a store with no ledger rows is.
export async function seedStaleProjections(store: Store): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    await db.deleteFrom('events_projections').execute();
  });
}
