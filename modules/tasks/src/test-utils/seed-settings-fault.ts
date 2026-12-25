import { EVENTS_OWNER } from '@heynixie/events';
import type { Store } from '@heynixie/storage';
import invariant from 'tiny-invariant';

// Leaves the settings of tasks as a fault does. After skipped, nixie missed an event that it can still
// read, so the next start heals it. After damaged, the newest change can never be read again.
export async function seedSettingsFault(store: Store, fault: 'skipped' | 'damaged'): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    const tables = EVENTS_OWNER.toTables(tx);

    if (fault === 'damaged') {
      const newest = await tables
        .selectFrom('events_log')
        .select('seq')
        .where('kind', '=', 'tasks.settings-changed')
        .orderBy('seq', 'desc')
        .limit(1)
        .executeTakeFirst();

      invariant(newest !== undefined, 'the log holds a change of the settings');

      await tables
        .updateTable('events_log')
        .set({ clear: 'no longer JSON' })
        .where('seq', '=', newest.seq)
        .execute();
    }

    const marked = await tables
      .updateTable('events_projections')
      .set({ stale: 1 })
      .where('owner', '=', 'tasks')
      .where('name', '=', 'settings-settings')
      .executeTakeFirst();

    invariant(marked.numUpdatedRows === 1n, 'tasks has a projection of its settings');
  });
}
