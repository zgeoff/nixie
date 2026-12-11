import { isPlaceCovered } from './is-place-covered';
import type { DestinationText, PlaceEntry, PlaceKey } from './types';

// The most specific entry that covers a destination, or null for a place with no entry: an exact or
// raw key, then the longer domain, then a self mark over a known one, so a contact you marked at
// your own address leaves it yours.
export function findPlace(
  entries: readonly PlaceEntry[],
  destination: DestinationText,
): PlaceEntry | null {
  const covering = entries.filter((entry) => isPlaceCovered(entry.key, destination));

  return (
    covering.toSorted(
      (left, right) =>
        rankKey(right.key) - rankKey(left.key) ||
        rankMark(right.mark) - rankMark(left.mark) ||
        compareIDs(left, right),
    )[0] ?? null
  );
}

const exactRank = 1_000_000;

function rankKey(key: PlaceKey): number {
  if (key.kind === 'site' || key.kind === 'mail_domain') {
    return key.subdomains ? key.domain.length : exactRank + key.domain.length;
  }

  return exactRank * 2;
}

const markRanks: Readonly<Record<'known' | 'self', number>> = { known: 1, self: 2 };

function rankMark(mark: PlaceEntry['mark']): number {
  return mark === null ? 0 : markRanks[mark];
}

function compareIDs(left: PlaceEntry, right: PlaceEntry): number {
  return left.placeID < right.placeID ? -1 : 1;
}
