import type { Store } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';

interface SkippedProjection {
  readonly owner: string;
  readonly name: string;
}

// Marks one projection incomplete after a skipped event, or removes the ledger to force a rebuild.
export async function seedStaleProjections(
  store: Store,
  skipped?: SkippedProjection,
): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    if (skipped) {
      await db
        .updateTable('events_projections')
        .set({ stale: 1 })
        .where('owner', '=', skipped.owner)
        .where('name', '=', skipped.name)
        .execute();

      return;
    }

    await db.deleteFrom('events_projections').execute();
  });
}
