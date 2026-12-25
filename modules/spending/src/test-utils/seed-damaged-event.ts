import { EVENTS_OWNER } from '@heynixie/events';
import type { Store } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { seedSkippedEvent } from './seed-skipped-event.ts';

export interface DamagedEvent {
  readonly kind: string;
  readonly projection: string;
}

// Damages the newest event of a kind for good, and marks the projection that reads it, so each start
// reads the log again and never gets past the damage.
export async function seedDamagedEvent(store: Store, damaged: DamagedEvent): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    const tables = EVENTS_OWNER.toTables(tx);

    const newest = await tables
      .selectFrom('events_log')
      .select('seq')
      .where('kind', '=', damaged.kind)
      .orderBy('seq', 'desc')
      .limit(1)
      .executeTakeFirst();

    invariant(newest !== undefined, `the log holds an event of ${damaged.kind}`);

    await tables
      .updateTable('events_log')
      .set({ clear: 'no longer JSON' })
      .where('seq', '=', newest.seq)
      .execute();
  });

  await seedSkippedEvent(store, damaged.projection);
}
