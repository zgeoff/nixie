import { openSqliteStore } from '@heynixie/store-sqlite';

// Leaves a pending timer's payload as a JSON array, as a damaged store would hold it. Call it
// while no host has the store open.
export function seedDamagedTimer(path: string, key: string): void {
  const opened = openSqliteStore(path);

  if (opened.kind !== 'opened') {
    throw new Error(`the test store did not open: ${opened.kind}`);
  }

  opened.store.transaction((sql) =>
    sql.run("UPDATE scheduling_timers SET payload = '[]' WHERE key = ?", key),
  );

  opened.store.close();
}
