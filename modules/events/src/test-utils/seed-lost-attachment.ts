import type { Store } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';

// Deletes one attachment row of an event, as a damaged or hand-edited file could.
export async function seedLostAttachment(store: Store, attachmentID: string): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    await db.deleteFrom('events_attachments').where('attachment_id', '=', attachmentID).execute();
  });
}
