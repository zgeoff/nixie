import { EVENTS_OWNER } from '@heynixie/events';
import type { Store } from '@heynixie/storage';
import { sql } from 'kysely';

// Leaves the store as a rebuild that skipped the key pair does, until a start rebuilds it.
export async function seedSkippedPair(store: Pick<Store, 'withWriteTransaction'>): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    await sql`delete from secrets_lock_pair`.execute(db);

    await db
      .updateTable('events_projections')
      .set({ stale: 1 })
      .where('owner', '=', 'secrets')
      .where('name', '=', 'locks')
      .execute();
  });
}
