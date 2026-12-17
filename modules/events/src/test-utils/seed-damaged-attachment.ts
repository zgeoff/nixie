import type { Store } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { flipLastBit } from './flip-last-bit.ts';

// Flips one bit of an attachment's sealed bytes, as a bad sector would.
export async function seedDamagedAttachment(store: Store, attachmentID: string): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    const row = await db
      .selectFrom('events_attachments')
      .select('content')
      .where('attachment_id', '=', attachmentID)
      .executeTakeFirstOrThrow();

    await db
      .updateTable('events_attachments')
      .set({ content: flipLastBit(row.content) })
      .where('attachment_id', '=', attachmentID)
      .execute();
  });
}
