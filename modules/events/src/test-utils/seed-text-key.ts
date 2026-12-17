import type { Store } from '@heynixie/storage';

// Stores an event's wrapped data key as text in place of bytes, as a damaged or hand-edited file
// could, so a read of that event's payload fails.
export function seedTextKey(store: Store, eventID: string): void {
  store.transaction((sql) => {
    sql.run(
      "UPDATE events_keys SET wrapped = 'not wrapped bytes' WHERE key_id = (SELECT key_id FROM events_log WHERE event_id = ?)",
      eventID,
    );
  });
}
