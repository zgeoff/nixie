import type { PolicyInput, ReadTx } from '@heynixie/kernel';
import { PROPOSED_LIMIT } from '../constants.ts';
import { collectCoveringTexts } from '../parse/collect-covering-texts.ts';
import { formatPlace } from '../parse/format-place.ts';
import { readCoveringRows } from '../state/read-covering-rows.ts';
import type { PlacesKit, PlacesOptions, PlacesScope, ReachedPlace } from '../types.ts';
import { parseHeldPlace } from './parse-held-place.ts';
import type { HeldPlace } from './parse-held-place.ts';
import { readOwnPlaces } from './read-own-places.ts';

// The choice on a card that marks known every place its action goes to that nothing covers yet. An
// action with a place that can't be read or is blocked gets none, because the mark would be refused.
export function makeMarkKnownOffer(kit: PlacesKit, options: PlacesOptions) {
  return kit.readPort(async (tx, asked: PolicyInput) => {
    const places = collectDistinctPlaces(asked.impact.destinations, options.hostKinds);

    if (places === null) {
      return [];
    }

    const own = await readOwnPlaces(tx.wired, options.own);

    const unmarked = await readUnmarked(
      tx,
      places,
      own.map((entry) => entry.text),
    );

    // one call marks no more places than the list takes
    if (unmarked === null || unmarked.length === 0 || unmarked.length > PROPOSED_LIMIT) {
      return [];
    }

    return [
      {
        label: `Mark ${formatList(unmarked)} known`,
        operation: 'places.mark',
        input: { places: unmarked.map((place) => ({ place })) },
      },
    ];
  });
}

// Each place the destinations name once, or null when one of them names none that nixie can read.
function collectDistinctPlaces(
  destinations: readonly HeldPlace[],
  hostKinds: readonly string[] | undefined,
): readonly ReachedPlace[] | null {
  const places = new Map<string, ReachedPlace>();

  for (const destination of destinations) {
    const place = parseHeldPlace(destination, hostKinds);

    if (place === null) {
      return null;
    }

    places.set(formatPlace(place), place);
  }

  return [...places.values()];
}

// The text of each place that neither the list nor your own places cover, or null when one is blocked.
async function readUnmarked(
  tx: Pick<ReadTx<PlacesScope>, 'db' | 'fingerprint'>,
  places: readonly ReachedPlace[],
  own: readonly string[],
): Promise<readonly string[] | null> {
  const unmarked: string[] = [];

  for (const place of places) {
    const blocked = await readCoveringRows(tx, place, 'blocked');

    if (blocked.length > 0) {
      return null;
    }

    const known = await readCoveringRows(tx, place, 'known');

    const covering = collectCoveringTexts(place, 'known');

    if (known.length === 0 && !own.some((text) => covering.includes(text))) {
      unmarked.push(formatPlace(place));
    }
  }

  return unmarked;
}

// Such as "shop.example", "shop.example and pay.example" or "a, b and c".
function formatList(places: readonly string[]): string {
  const last = places.at(-1) ?? '';

  return places.length < 2 ? last : `${places.slice(0, -1).join(', ')} and ${last}`;
}
