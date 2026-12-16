import { seedDamagedPayload } from '@heynixie/events/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';

// Flips one bit of a stopped store's sealed payload, as a damaged disk would.
export function damagePayload(dataPath: string, eventID: string): void {
  const opened = openSqliteStore(dataPath);

  if (opened.kind !== 'opened') {
    throw new Error(`store at ${dataPath} did not open: ${opened.kind}`);
  }

  seedDamagedPayload(opened.store, eventID);

  opened.store.close();
}
