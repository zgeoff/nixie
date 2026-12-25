import type { PolicyInput } from '@heynixie/kernel';
import { collectCoveringTexts } from '../parse/collect-covering-texts.ts';
import { formatPlace } from '../parse/format-place.ts';
import { readCoveringRows } from '../state/read-covering-rows.ts';
import type { PlacesKit, PlacesOptions, ReachedPlace } from '../types.ts';
import { parseHeldPlace } from './parse-held-place.ts';
import type { HeldPlace } from './parse-held-place.ts';
import { readOwnPlaces } from './read-own-places.ts';

// The choice on a card that marks known the one place its action goes to. An action with no place, with
// several, or with one that a list or a feature of yours holds already gets none.
export function makeMarkKnownOffer(kit: PlacesKit, options: PlacesOptions) {
  return kit.readPort(async (tx, asked: PolicyInput) => {
    const place = pickOnePlace(asked.impact.destinations, options.hostKinds);

    if (place === null) {
      return [];
    }

    const own = await readOwnPlaces(tx.wired, options.own);

    const covering = collectCoveringTexts(place, 'known');

    const known = await readCoveringRows(tx, place, 'known');
    const blocked = await readCoveringRows(tx, place, 'blocked');

    if (
      known.length > 0 ||
      blocked.length > 0 ||
      own.some((entry) => covering.includes(entry.text))
    ) {
      return [];
    }

    const text = formatPlace(place);

    return [
      {
        label: `Mark ${text} known`,
        operation: 'places.mark',
        input: { place: text, onCard: true },
      },
    ];
  });
}

// The place that every destination names, or null.
function pickOnePlace(
  destinations: readonly HeldPlace[],
  hostKinds: readonly string[] | undefined,
): ReachedPlace | null {
  const [first, ...rest] = destinations.map((held) => parseHeldPlace(held, hostKinds));

  if (first === undefined || first === null) {
    return null;
  }

  const text = formatPlace(first);
  const isOne = rest.every((place) => place !== null && formatPlace(place) === text);

  return isOne ? first : null;
}
