import { EVENTS_OWNER } from '@heynixie/events';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import type { Store } from '@heynixie/storage';
import { sql } from 'kysely';

// Leaves each queued send as an older nixie kept it, with nothing of what becomes of one that nobody
// can settle, for the next start to rebuild from.
export async function seedOlderSends(store: Store): Promise<void> {
  await store.withWriteTransaction((tx) =>
    EVENTS_OWNER.toTables(tx)
      .updateTable('events_log')
      .set({ clear: sql`json_remove(clear, '$.whenUnknown')` })
      .where('kind', '=', 'kernel.send-queued')
      .execute(),
  );

  await seedStaleProjections(store);
}
