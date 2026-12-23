import type { Store } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';

// Records that another version built each projection of the owner, as a store from another release
// does. The rows stay as they are.
export async function seedRecordedVersion(
  store: Store,
  owner: string,
  version: number,
): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    await EVENTS_OWNER.toTables(tx)
      .updateTable('events_projections')
      .set({ version: String(version) })
      .where('owner', '=', owner)
      .execute();
  });
}
