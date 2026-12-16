import type { Store } from '@heynixie/storage';

// Marks a present event erased without clearing its key, payload or attachments, as a damaged file
// could. The schema's checks would refuse this update, so it turns them off for the one statement.
export function seedErasedFlag(store: Store, eventID: string): void {
  store.transaction((sql) => {
    sql.run('PRAGMA ignore_check_constraints = ON');
    sql.run('UPDATE events_log SET erased = 1, erased_at_ms = 1 WHERE event_id = ?', eventID);
    sql.run('PRAGMA ignore_check_constraints = OFF');
  });
}
