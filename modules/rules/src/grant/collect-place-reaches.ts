import { isSiteKind } from '../match/is-site-kind.ts';
import type { PlaceReach } from '../types.ts';
import { joinPlaceEntries } from './join-place-entries.ts';
import { toPlaceEntry } from './to-place-entry.ts';

// What a yes to a task covers: nixie itself, then the sites among its places, then the rest. A list with
// a site in it holds each contact to the list, so an address beside one would make every mail ask.
export function collectPlaceReaches(places: readonly string[]): readonly PlaceReach[] {
  const entries = places
    .map((place) => toPlaceEntry(place))
    .filter((entry) => entry.kind !== 'payment-frame');

  const sites = joinPlaceEntries(entries.filter((entry) => isSiteKind(entry.kind)));
  const rest = joinPlaceEntries(entries.filter((entry) => !isSiteKind(entry.kind)));

  return ['none', ...[sites, rest].filter((reach) => reach.length > 0)];
}
