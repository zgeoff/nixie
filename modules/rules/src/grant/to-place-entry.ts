import type { PlaceReach } from '../types.ts';

export type PlaceEntry = Exclude<PlaceReach, 'none'>[number];

// The place of a task's parsed line, as a rule lists it.
export function toPlaceEntry(place: string): PlaceEntry {
  const at = place.indexOf(' ');

  return at === -1 ? { kind: place } : { kind: place.slice(0, at), in: [place.slice(at + 1)] };
}
