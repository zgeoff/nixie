import type { Store } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { flipLastBit } from './flip-last-bit.ts';

// Flips one bit of an event's sealed payload, as damage on disk would, so the payload fails to open.
export async function seedDamagedPayload(store: Store, eventID: string): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    const row = await db
      .selectFrom('events_log')
      .select('payload')
      .where('event_id', '=', eventID)
      .executeTakeFirstOrThrow();

    if (row.payload === null) {
      throw new Error(`event ${eventID} has no sealed payload to damage`);
    }

    await db
      .updateTable('events_log')
      .set({ payload: flipLastBit(row.payload) })
      .where('event_id', '=', eventID)
      .execute();
  });
}
