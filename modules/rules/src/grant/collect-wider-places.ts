import { PLACE_LIST_NAME } from '../constants.ts';
import { isPlacesMatch } from '../match/is-places-match.ts';
import type { PlaceEntry } from './to-place-entry.ts';
import { toPlaceEntry } from './to-place-entry.ts';

// The places asked for that no place of the other list covers. Both hold parsed places. A pattern or a
// list is covered only by itself or by any place of its kind.
export function collectWiderPlaces(
  asked: readonly string[],
  had: readonly string[],
): readonly string[] {
  const held = had.map((place) => toPlaceEntry(place));

  return asked.filter((place) => !had.includes(place) && !isCoveredBy(held, toPlaceEntry(place)));
}

function isCoveredBy(held: readonly PlaceEntry[], asked: PlaceEntry): boolean {
  const id = asked.in?.[0];

  if (held.some((entry) => entry.kind === asked.kind && entry.in === undefined)) {
    return true;
  }

  return (
    id !== undefined &&
    !id.includes('*') &&
    !PLACE_LIST_NAME.test(id) &&
    held.some((entry) =>
      isPlacesMatch([entry], { destinations: [{ kind: asked.kind, id }], contacts: [] }, true),
    )
  );
}
