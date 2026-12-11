import type { Log } from '@heynixie/log/records';
import type { PlaceRef, PolicyPlace } from '@heynixie/policy/place';
import { readPlaces } from '@heynixie/policy/place';

type PlaceLog = Pick<Log, 'deploymentKey' | 'writer'>;

// The places of a list of references, each with the mark and the name the list gives it. A call
// decides under its snapshot, so a place you unmarked, renamed or removed since changes nothing for
// it.
export async function readPolicyPlaces(
  log: PlaceLog,
  places: readonly PlaceRef[],
): Promise<readonly PolicyPlace[]> {
  const stored = await readPlaces(log, {
    placeIDs: places.map((place) => place.placeID),
    nameSequences: new Map(places.map((place) => [place.placeID, place.nameSequence ?? null])),
  });

  const marks = new Map(places.map((place) => [place.placeID, place.mark]));

  return stored.map((place) => ({
    placeID: place.placeID,
    shortID: place.shortID,
    key: place.key,
    mark: marks.get(place.placeID) ?? null,
    name: place.name,
  }));
}
