import { isSiteKind } from '../match/is-site-kind.ts';
import type { PlaceReach } from '../types.ts';
import type { PlaceEntry } from './to-place-entry.ts';
import { toPlaceEntry } from './to-place-entry.ts';

// What a yes to a task covers: nixie itself, then the sites among its places, then the rest. A list with
// a site in it holds each contact to the list, so an address beside one would make every mail ask.
export function collectPlaceReaches(places: readonly string[]): readonly PlaceReach[] {
  const entries = places.map((place) => toPlaceEntry(place));
  const sites = joinEntries(entries.filter((entry) => isSiteKind(entry.kind)));
  const rest = joinEntries(entries.filter((entry) => !isSiteKind(entry.kind)));

  return ['none', ...[sites, rest].filter((reach) => reach.length > 0)];
}

// One entry for each kind. A kind with any place needs no other of it.
function joinEntries(entries: readonly PlaceEntry[]): PlaceEntry[] {
  return [...Map.groupBy(entries, (entry) => entry.kind)].map(([kind, group]) =>
    group.some((entry) => entry.in === undefined)
      ? { kind }
      : { kind, in: group.flatMap((entry) => entry.in ?? []) },
  );
}
