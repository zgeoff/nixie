import type { Store } from '@heynixie/storage';

// Deletes the row that records which key ring the log is bound to, as a damaged file could.
export function seedLostKeyCheck(store: Store): void {
  store.transaction((sql) => {
    sql.run('DELETE FROM events_key_check');
  });
}
