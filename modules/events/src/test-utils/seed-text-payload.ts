import type { Store } from '@heynixie/storage';

// Stores an event's payload as text in place of its sealed bytes, as a damaged or hand-edited file
// could, so a read of that payload fails.
export function seedTextPayload(store: Store, eventID: string): void {
  store.transaction((sql) => {
    sql.run(
      "UPDATE events_log SET payload = 'not sealed bytes' WHERE event_id = ? AND erased = 0",
      eventID,
    );
  });
}
