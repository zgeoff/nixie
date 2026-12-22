import type { Store } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';

// Flips one bit in the name of an event's first clear field, as a bad sector would. The clear fields
// still parse, so the envelope opens, with that field under another name.
export async function seedAlteredClear(store: Store, eventID: string): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    const row = await db
      .selectFrom('events_log')
      .select('clear')
      .where('event_id', '=', eventID)
      .executeTakeFirstOrThrow();

    if (!row.clear.startsWith('{"')) {
      throw new Error(`event ${eventID} has no clear field to alter`);
    }

    const altered = String.fromCodePoint((row.clear.codePointAt(2) ?? 0) ^ 1);

    await db
      .updateTable('events_log')
      .set({ clear: `{"${altered}${row.clear.slice(3)}` })
      .where('event_id', '=', eventID)
      .execute();
  });
}
