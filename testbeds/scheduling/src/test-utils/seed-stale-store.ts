import { seedStaleProjections } from '@heynixie/events/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';

// Leaves every projection due for a rebuild at the next start. Call it while no host has the store
// open.
export function seedStaleStore(path: string): void {
  const opened = openSqliteStore(path);

  if (opened.kind !== 'opened') {
    throw new Error(`the test store did not open: ${opened.kind}`);
  }

  seedStaleProjections(opened.store);

  opened.store.close();
}
