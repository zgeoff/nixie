import type { Store } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { flipLastBit } from './flip-last-bit.ts';

// Flips one bit of a derived attachment's sealed bytes, as damage on disk would.
export async function seedDamagedDerived(
  store: Store,
  eventID: string,
  name: string,
): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    const row = await db
      .selectFrom('events_derived')
      .select('content')
      .where('event_id', '=', eventID)
      .where('name', '=', name)
      .executeTakeFirstOrThrow();

    await db
      .updateTable('events_derived')
      .set({ content: flipLastBit(row.content) })
      .where('event_id', '=', eventID)
      .where('name', '=', name)
      .execute();
  });
}
