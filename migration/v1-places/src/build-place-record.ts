import type { ImportRecord } from '@heynixie/events/import';
import type { PlaceAddedClear, PlaceAddedPayload } from '@heynixie/places';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { PLACES_FEATURE, PLACE_SUBJECT_TYPE } from './constants.ts';
import type { PlannedPlace } from './types.ts';

export interface PlaceIDs {
  readonly eventID: string;
  readonly placeID: string;
  readonly shortID: string;
}

// The places.added that a live nixie would have written for the place. A proposal was the assistant's
// act, and you made every other entry.
export function buildPlaceRecord(
  place: PlannedPlace,
  ids: PlaceIDs,
  target: Pick<StagedStore, 'actors' | 'eventIDOf' | 'fingerprint'>,
): ImportRecord {
  const clear: PlaceAddedClear = {
    kind: place.kind,
    level: place.level,
    key: target.fingerprint(PLACES_FEATURE, place.text),
    addedBy: place.addedBy,
  };

  const payload: PlaceAddedPayload = { place: place.text, name: place.name };

  return {
    eventID: ids.eventID,
    atMs: place.atMs,
    actorID: place.addedBy === 'proposal' ? target.actors.assistantID : target.actors.ownerID,
    kind: 'places.added',
    subject: { type: PLACE_SUBJECT_TYPE, id: ids.placeID },
    shortID: ids.shortID,
    references: place.sequences.map((sequence) => ({
      role: 'copied-from',
      target: { type: 'event', id: target.eventIDOf(sequence) },
    })),
    clear: { ...clear },
    content: { kind: 'present', payload: { ...payload } },
  };
}
