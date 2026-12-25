import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { TEXT_KINDS } from '../constants.ts';
import type { TextsTables } from '../types.ts';
import { parseTextEvent } from './parse-text-event.ts';

// Every text that arrived or went. A forgotten one keeps the provider's ID, so the poll never reads it
// in again.
export const textsProjection: Projection<TextsTables> = {
  name: 'texts',
  version: 1,
  kinds: Object.values(TEXT_KINDS),
  reset: async (db) => {
    await db.deleteFrom('texts_texts').execute();
  },
  apply: (db, event) => writeRow(db, event, event.eventID),
  forget: (db, event) => writeRow(db, event, null),
};

type ProjectionDB = Parameters<Projection<TextsTables>['forget']>[0];

// eventID is null for an erased event, whose words are gone.
async function writeRow(
  db: ProjectionDB,
  event: EventEnvelope,
  eventID: string | null,
): Promise<void> {
  const text = parseTextEvent(event.kind, event.clear);

  await db
    .insertInto('texts_texts')
    .values({
      text_id: event.subject.id,
      seq: event.seq,
      direction: text.direction,
      provider_id: text.providerID,
      at_ms: text.atMs,
      number_id: text.numberID,
      event_id: eventID,
    })
    .onConflict((conflict) => conflict.column('text_id').doUpdateSet({ event_id: eventID }))
    .execute();
}
