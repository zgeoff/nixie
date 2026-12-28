import type { WriteTransaction } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import type { EventLog } from '../types.ts';
import { importEvents } from './import-events.ts';

export async function seedGappedHistory(tx: WriteTransaction, log: EventLog): Promise<void> {
  const imported = await importEvents(
    tx,
    log,
    ['old-1', 'old-2'].map((eventID) => ({
      eventID,
      atMs: 100,
      actorID: 'old-actor',
      kind: 'history.note',
      subject: { type: 'history.note', id: eventID },
      content: { kind: 'present', payload: {} },
    })),
  );

  invariant(imported.kind === 'imported', 'the history could not be seeded');

  const db = EVENTS_OWNER.toTables(tx);

  // Existing stores can have gaps between imported events that the test importer cannot create.
  await db.updateTable('events_log').set({ seq: 3 }).where('event_id', '=', 'old-1').execute();
  await db.updateTable('events_log').set({ seq: 7 }).where('event_id', '=', 'old-2').execute();
}
