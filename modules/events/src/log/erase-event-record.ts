import type { WriteTransaction } from '@heynixie/storage';
import type { WhyErased } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';
import { hasContentLeft } from './has-content-left.ts';
import { LOST_CLEAR, isClearIntact } from './read-envelope.ts';

interface RecordErasure {
  readonly atMs: number;
  readonly why: WhyErased;
}

// Deletes the key, the sealed payload, the attachments and the derived attachments of one event,
// and keeps its envelope. Clear fields that no longer open give way to a mark that they are lost, so
// the envelope opens. A forget of an event already erased takes over its reason.
export async function eraseEventRecord(
  tx: WriteTransaction,
  eventID: string,
  erasure: RecordErasure,
): Promise<void> {
  const db = EVENTS_OWNER.toTables(tx);

  const row = await db
    .selectFrom('events_log')
    .select(['key_id', 'clear'])
    .where('event_id', '=', eventID)
    .where(hasContentLeft)
    .executeTakeFirst();

  if (row === undefined) {
    if (erasure.why === 'forget') {
      await writeForgottenReason(tx, eventID);
    }

    return;
  }

  if (row.key_id !== null) {
    await db.deleteFrom('events_keys').where('key_id', '=', row.key_id).execute();
  }

  await db.deleteFrom('events_attachments').where('event_id', '=', eventID).execute();
  await db.deleteFrom('events_derived').where('event_id', '=', eventID).execute();

  await db
    .updateTable('events_log')
    .set({
      key_id: null,
      payload: null,
      erased: 1,
      erased_at_ms: erasure.atMs,
      erased_why: erasure.why,
      attachment_count: 0,
      ...(isClearIntact(row) ? {} : { clear: LOST_CLEAR }),
    })
    .where('event_id', '=', eventID)
    .execute();
}

async function writeForgottenReason(tx: WriteTransaction, eventID: string): Promise<void> {
  const db = EVENTS_OWNER.toTables(tx);

  const row = await db
    .selectFrom('events_log')
    .select('clear')
    .where('event_id', '=', eventID)
    .where('erased_why', 'is not', null)
    .executeTakeFirst();

  if (row === undefined) {
    return;
  }

  await db
    .updateTable('events_log')
    .set({ erased_why: 'forget', ...(isClearIntact(row) ? {} : { clear: LOST_CLEAR }) })
    .where('event_id', '=', eventID)
    .execute();
}
