import { readSnapshotPolicy } from '@heynixie/definitions';
import type { Log } from '@heynixie/log/records';
import type { PlaceRef, PolicyPlace } from '@heynixie/policy/place';
import { readPlaces } from '@heynixie/policy/place';

type PlaceLog = Pick<Log, 'deploymentKey' | 'writer'>;

// The places of the directory that a definitions snapshot holds, each at the level and with the
// name the snapshot gives it. A call decides under its snapshot, so a place you blocked, renamed or
// removed since changes nothing for it.
export async function readSnapshotPlaces(
  log: PlaceLog,
  snapshotHash: string,
): Promise<readonly PolicyPlace[]> {
  const read = await readSnapshotPolicy(log.writer.db, snapshotHash);

  return readPolicyPlaces(log, read.places);
}

// The stored places that a snapshot's policy lists, for a caller that has read the policy already.
export async function readPolicyPlaces(
  log: PlaceLog,
  places: readonly PlaceRef[],
): Promise<readonly PolicyPlace[]> {
  const stored = await readPlaces(log, {
    placeIDs: places.map((place) => place.placeID),
    nameSequences: new Map(places.map((place) => [place.placeID, place.nameSequence ?? null])),
  });

  const levels = new Map(places.map((place) => [place.placeID, place.trust]));

  return stored.map((place) => ({
    placeID: place.placeID,
    shortID: place.shortID,
    key: place.key,
    trust: levels.get(place.placeID) ?? place.trust,
    name: place.name,
  }));
}
