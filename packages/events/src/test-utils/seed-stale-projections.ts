import type { Store } from '@heynixie/storage';

// Leaves every projection due for a rebuild at the next sync, as a store with no ledger rows is.
export function seedStaleProjections(store: Store): void {
  store.transaction((sql) => sql.run('DELETE FROM events_projections'));
}
