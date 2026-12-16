import { seedDamagedPayload } from '@heynixie/events/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';

// Leaves one event's sealed payload unreadable, as a damaged store would hold it. Call it while no
// host has the store open.
export function seedDamagedEvent(path: string, eventID: string): void {
  const opened = openSqliteStore(path);

  if (opened.kind !== 'opened') {
    throw new Error(`the test store did not open: ${opened.kind}`);
  }

  seedDamagedPayload(opened.store, eventID);

  opened.store.close();
}
