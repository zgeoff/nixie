import type { WriteTransaction } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import type { RecordWriter } from '../log/write-event-record.ts';
import { seedHistory } from './seed-history.ts';

export async function seedGappedHistory(tx: WriteTransaction, writer: RecordWriter): Promise<void> {
  await seedHistory(
    tx,
    writer,
    ['old-1', 'old-2'].map((eventID) => ({
      eventID,
      atMs: 100,
      actorID: 'old-actor',
      kind: 'history.note',
      subject: { type: 'history.note', id: eventID },
      content: { kind: 'present', payload: {} },
    })),
  );

  const db = EVENTS_OWNER.toTables(tx);

  // Existing stores can have gaps between imported events.
  await db.updateTable('events_log').set({ seq: 3 }).where('event_id', '=', 'old-1').execute();
  await db.updateTable('events_log').set({ seq: 7 }).where('event_id', '=', 'old-2').execute();
}
