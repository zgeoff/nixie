import type { Store } from '@heynixie/storage';

// Flips one bit of an event's sealed payload, as damage on disk would, so the payload fails to open.
export function seedDamagedPayload(store: Store, eventID: string): void {
  store.transaction((sql) => {
    const row = sql.get('SELECT payload FROM events_log WHERE event_id = ?', eventID);
    const sealed = row?.['payload'];

    if (!(sealed instanceof Uint8Array) || sealed.length === 0) {
      throw new Error(`event ${eventID} has no sealed payload to damage`);
    }

    const damaged = Uint8Array.from(sealed);

    damaged[damaged.length - 1] = (damaged.at(-1) ?? 0) ^ 1;

    sql.run('UPDATE events_log SET payload = ? WHERE event_id = ?', damaged, eventID);
  });
}
