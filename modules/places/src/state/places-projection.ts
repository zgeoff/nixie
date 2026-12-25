import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { PLACE_EVENT_KINDS } from '../constants.ts';
import type { PlacesTables } from '../types.ts';
import { parseAddedClear } from './parse-added-clear.ts';
import { parseChangedClear } from './parse-changed-clear.ts';

// The list as it stands. An event about a place whose own entry was erased finds no row and changes
// nothing.
export const placesProjection: Projection<PlacesTables> = {
  name: 'places',
  version: 1,
  kinds: PLACE_EVENT_KINDS,
  reset: async (db) => {
    await db.deleteFrom('places_places').execute();
  },
  apply: (db, event) =>
    match(event.kind)
      .with('places.added', () => insertPlace(db, event))
      .with('places.changed', () => updatePlace(db, event, event.eventID))
      .otherwise(() => removePlace(db, event)),
  forget: (db, event) =>
    event.kind === 'places.changed' ? updatePlace(db, event, null) : removePlace(db, event),
};

type ProjectionDB = Parameters<Projection<PlacesTables>['forget']>[0];

type ProjectedEvent = Parameters<Projection<PlacesTables>['apply']>[1];

async function insertPlace(db: ProjectionDB, event: ProjectedEvent): Promise<void> {
  const clear = parseAddedClear(event.clear);

  await db
    .insertInto('places_places')
    .values({
      place_id: event.subject.id,
      kind: clear.kind,
      level: clear.level,
      key: clear.key,
      level_seq: event.seq,
      added_event_id: event.eventID,
      name_event_id: event.eventID,
      name_seq: event.seq,
      added_by: clear.addedBy,
      added_at_ms: event.atMs,
    })
    .execute();
}

// The level and whether the name changed stand in the clear part, so they outlive the event's words.
// nameEventID is null for an erased event, whose name is gone.
async function updatePlace(
  db: ProjectionDB,
  event: EventEnvelope,
  nameEventID: string | null,
): Promise<void> {
  const clear = parseChangedClear(event.clear);

  if (clear.level !== undefined) {
    await db
      .updateTable('places_places')
      .set({ level: clear.level, level_seq: event.seq })
      .where('place_id', '=', event.subject.id)
      .where('level_seq', '<=', event.seq)
      .execute();
  }

  if (clear.isRenamed === true) {
    await db
      .updateTable('places_places')
      .set({ name_event_id: nameEventID, name_seq: event.seq })
      .where('place_id', '=', event.subject.id)
      .where('name_seq', '<=', event.seq)
      .execute();
  }
}

async function removePlace(db: ProjectionDB, event: EventEnvelope): Promise<void> {
  await db.deleteFrom('places_places').where('place_id', '=', event.subject.id).execute();
}
