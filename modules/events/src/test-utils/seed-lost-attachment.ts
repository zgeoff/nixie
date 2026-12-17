import type { Store } from '@heynixie/storage';

// Deletes one attachment row of an event, as a damaged or hand-edited file could.
export function seedLostAttachment(store: Store, attachmentID: string): void {
  store.transaction((sql) => {
    sql.run('DELETE FROM events_attachments WHERE attachment_id = ?', attachmentID);
  });
}
