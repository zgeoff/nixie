import { findPlace, parsePlace, readPlaces } from '@heynixie/policy/place';
import type { VaultContext } from '../types';

// The ID of the place that covers an origin's site in the directory, or null for an origin with no
// place and for one that a block covers. The entry keeps it, so the card and a rule's "always
// allow" can name the site.
export async function readOriginPlaceID(
  context: VaultContext,
  origin: string | undefined,
): Promise<string | null> {
  if (origin === undefined) {
    return null;
  }

  const places = await readPlaces(context.log);

  const found = findPlace(places, { parsed: parsePlace(origin), raw: origin });

  return found === null || found.trust === 'blocked' ? null : found.placeID;
}
