import type { Store } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { buildSealContext } from '../crypto/build-seal-context.ts';
import { sealBytes } from '../crypto/seal-bytes.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { openPayload, readSealedRecords } from '../log/read-envelope.ts';
import type { AttachmentInfo, KeyRing } from '../types.ts';

// Gives a present event attachments, as an archive entry of the one-time import has them: a row for
// each, and a payload sealed with their IDs.
export async function seedAttachments(
  store: Store,
  keyRing: KeyRing,
  eventID: string,
  attachments: readonly AttachmentInfo[],
): Promise<void> {
  await store.withWriteTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    const records = await readSealedRecords(tx, [eventID]);

    const record = records.get(eventID);
    const read = openPayload(keyRing, record);

    invariant(
      read.kind === 'present' && record?.wrappedKey !== undefined && record.row.key_id !== null,
      'the event is present',
    );

    const payload = sealBytes(
      keyRing.unwrap(record.row.key_id, record.wrappedKey),
      new TextEncoder().encode(JSON.stringify(read.payload)),
      buildSealContext(
        eventID,
        record.row.kind,
        attachments.map((attachment) => attachment.attachmentID),
      ),
    );

    await db
      .updateTable('events_log')
      .set({ payload, attachment_count: attachments.length })
      .where('event_id', '=', eventID)
      .execute();

    for (const [position, attachment] of attachments.entries()) {
      await db
        .insertInto('events_attachments')
        .values({
          attachment_id: attachment.attachmentID,
          event_id: eventID,
          position,
          size_bytes: attachment.sizeBytes,
          content: new Uint8Array(attachment.sizeBytes),
        })
        .execute();
    }
  });
}
