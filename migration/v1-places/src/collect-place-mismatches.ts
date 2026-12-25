import type { JsonObject, Reference, SubjectRef } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import type { Mismatch, StagedStore } from '@heynixie/v1-import/extension';
import { buildPlaceRecord } from './build-place-record.ts';
import { PLACES_FEATURE } from './constants.ts';
import type { PlannedPlace } from './types.ts';

export interface StagedPlaceEvent {
  readonly kind: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly subject: SubjectRef;
  readonly shortID: string | null;
  readonly references: readonly Reference[];
  readonly clear: JsonObject;

  // null when it can't be read back
  readonly payload: JsonObject | null;
}

// Compares each planned place with the staged event that has its key. No mismatch says a place's
// words, only its short ID. An entry that v1 had no ID for is taken with the ID the import gave it.
export function collectPlaceMismatches(
  places: readonly PlannedPlace[],
  events: readonly StagedPlaceEvent[],
  target: Pick<StagedStore, 'actors' | 'eventIDOf' | 'fingerprint'>,
): readonly Mismatch[] {
  const mismatches: Mismatch[] = [];
  const byKey = Map.groupBy(events, (event) => event.clear['key']);

  for (const place of places) {
    const what =
      place.entry === null
        ? `a place blocked in v1 on ${new Date(place.atMs).toISOString()}`
        : `place ${place.entry.shortID}`;

    const key = target.fingerprint(PLACES_FEATURE, place.text);
    const [event, ...others] = byKey.get(key) ?? [];

    if (event === undefined || others.length > 0) {
      const found = event === undefined ? 0 : others.length + 1;

      mismatches.push({ what, detail: `has ${String(found)} staged events, expected 1` });
      continue;
    }

    const wanted = buildPlaceRecord(
      place,
      {
        eventID: '',
        placeID: place.entry?.placeID ?? event.subject.id,
        shortID: place.entry?.shortID ?? event.shortID ?? '',
      },
      target,
    );

    const fields = collectDifferingFields(event, wanted);

    if (fields.length > 0) {
      mismatches.push({ what, detail: `its staged event differs from v1 in ${fields.join(', ')}` });
    }
  }

  if (events.length > places.length) {
    mismatches.push({
      what: 'places',
      detail: `the staged log holds ${String(events.length)} events about places, expected ${String(places.length)}`,
    });
  }

  return mismatches;
}

const COMPARED_FIELDS = [
  'kind',
  'atMs',
  'actorID',
  'subject',
  'shortID',
  'references',
  'clear',
  'payload',
] as const;

function collectDifferingFields(event: StagedPlaceEvent, wanted: ImportRecord): readonly string[] {
  const expected: StagedPlaceEvent = {
    kind: wanted.kind,
    atMs: wanted.atMs,
    actorID: wanted.actorID,
    subject: wanted.subject,
    shortID: wanted.shortID ?? null,
    references: wanted.references ?? [],
    clear: wanted.clear ?? {},
    payload: wanted.content.kind === 'present' ? wanted.content.payload : null,
  };

  return COMPARED_FIELDS.filter((field) => !Bun.deepEquals(event[field], expected[field]));
}
