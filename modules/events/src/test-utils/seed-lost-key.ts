import type { Store } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';

// Deletes the key of one event, as a restore of an older copy does for an event forgotten since.
export async function seedLostKey(store: Store, eventID: string): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    await db
      .deleteFrom('events_keys')
      .where('key_id', 'in', (eb) =>
        eb
          .selectFrom('events_log')
          .select((inner) => inner.ref('events_log.key_id').$notNull().as('key_id'))
          .where('event_id', '=', eventID),
      )
      .execute();
  });
}
