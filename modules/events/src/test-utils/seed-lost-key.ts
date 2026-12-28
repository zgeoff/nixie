import type { Store } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';

// Deletes the key of one event, as in a legacy copy joined with later keys that no longer hold it.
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
