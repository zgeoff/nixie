import type { Store } from '@heynixie/storage';

// Flips one bit of an attachment's sealed bytes on disk, as a bad sector would.
export function seedDamagedAttachment(store: Store, attachmentID: string): void {
  store.transaction((sql) => {
    const row = sql.get(
      'SELECT content FROM events_attachments WHERE attachment_id = ?',
      attachmentID,
    );

    const sealed = row?.['content'];

    if (!(sealed instanceof Uint8Array) || sealed.length === 0) {
      throw new Error(`attachment ${attachmentID} has no sealed bytes to damage`);
    }

    const damaged = Uint8Array.from(sealed);

    damaged[damaged.length - 1] = (damaged.at(-1) ?? 0) ^ 1;

    sql.run(
      'UPDATE events_attachments SET content = ? WHERE attachment_id = ?',
      damaged,
      attachmentID,
    );
  });
}
