import type { Store } from '@heynixie/storage';

// Marks a present event erased and drops its key and payload but keeps its attachment rows, as a
// damaged file could. It passes the schema's checks, which a store write can't skip.
export function seedErasedFlag(store: Store, eventID: string): void {
  store.transaction((sql) => {
    sql.run(
      'UPDATE events_log SET key_id = NULL, payload = NULL, erased = 1, erased_at_ms = 1, attachment_count = 0 WHERE event_id = ?',
      eventID,
    );
  });
}
