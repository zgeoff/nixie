import type { Sql } from '@heynixie/storage';
import { findRowField } from './get-row-field.ts';

// Deletes the key, the sealed payload and the attachments of one event, and keeps its envelope.
export function eraseEventRecord(sql: Sql, eventID: string, erasedAtMs: number): void {
  const row = sql.get('SELECT key_id FROM events_log WHERE event_id = ? AND erased = 0', eventID);

  if (row === undefined) {
    return;
  }

  const keyID = findRowField(row, 'key_id', 'text');

  if (keyID !== null) {
    sql.run('DELETE FROM events_keys WHERE key_id = ?', keyID);
  }

  sql.run('DELETE FROM events_attachments WHERE event_id = ?', eventID);

  sql.run(
    'UPDATE events_log SET key_id = NULL, payload = NULL, erased = 1, erased_at_ms = ?, attachment_count = 0 WHERE event_id = ?',
    erasedAtMs,
    eventID,
  );
}
