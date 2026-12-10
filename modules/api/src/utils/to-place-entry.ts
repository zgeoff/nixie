import type { PlaceRuleLists, StoredPlace } from '@heynixie/policy/place';
import { formatPlaceKey, pickPlaceLevel } from '@heynixie/policy/place';

// A place as the clients read it. A raw key and a key of one of your own places carry no subdomains.
// The trust is the level that the place's mark and the place rules give it.
export function toPlaceEntry(place: StoredPlace, lists: PlaceRuleLists) {
  const key = place.key;

  return {
    placeID: place.placeID,
    shortID: place.shortID,
    kind: key.kind,
    key: formatPlaceKey(key),
    subdomains: (key.kind === 'site' || key.kind === 'mail_domain') && key.subdomains,
    trust: pickPlaceLevel(place, lists),
    name: place.name,
    addedBy: place.addedBy,
    lastUsedAt: place.lastUsedAt === null ? null : new Date(place.lastUsedAt),
  };
}
