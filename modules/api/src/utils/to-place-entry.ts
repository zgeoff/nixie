import type { StoredPlace } from '@heynixie/policy/place';
import { formatPlaceKey } from '@heynixie/policy/place';

// A place as the clients read it. A raw key and a key of one of your own places carry no subdomains.
export function toPlaceEntry(place: StoredPlace) {
  const key = place.key;

  return {
    placeID: place.placeID,
    shortID: place.shortID,
    kind: key.kind,
    key: formatPlaceKey(key),
    subdomains: (key.kind === 'site' || key.kind === 'mail_domain') && key.subdomains,
    trust: place.trust,
    name: place.name,
    addedBy: place.addedBy,
    lastUsedAt: place.lastUsedAt === null ? null : new Date(place.lastUsedAt),
  };
}
