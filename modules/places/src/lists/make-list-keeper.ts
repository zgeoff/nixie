import type { WiredReadPort } from '@heynixie/kernel';
import { readCoveringRows } from '../state/read-covering-rows.ts';
import type { PlaceLevel, PlacesKit, PlacesOptions } from '../types.ts';
import { parseHeldPlace } from './parse-held-place.ts';
import type { HeldPlace } from './parse-held-place.ts';

// Answers for one place of an action: since when it is on the list, by the log's order, or null when
// it isn't on it. This is the shape that rules asks of a list, which no feature may import.
export type PlaceListKeeper = WiredReadPort<
  [place: HeldPlace],
  { readonly sinceSeq: number } | null
>;

// The keeper of the places at the level, read as the list stands. It reads the place itself, so the form
// that the action wrote doesn't matter.
export function makeListKeeper(
  kit: PlacesKit,
  options: Pick<PlacesOptions, 'hostKinds'>,
  level: PlaceLevel,
): PlaceListKeeper {
  return kit.readPort(async (tx, held: HeldPlace) => {
    const place = parseHeldPlace(held, options.hostKinds);
    const rows = place === null ? [] : await readCoveringRows(tx, place, level);

    return rows.length === 0 ? null : { sinceSeq: Math.max(...rows.map((row) => row.level_seq)) };
  });
}
