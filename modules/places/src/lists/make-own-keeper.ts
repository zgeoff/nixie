import { match } from 'ts-pattern';
import { collectCoveringTexts } from '../parse/collect-covering-texts.ts';
import type { PlacesOptions } from '../types.ts';
import type { PlaceListKeeper } from './make-list-keeper.ts';
import { parseHeldPlace } from './parse-held-place.ts';
import { readOwnPlaces } from './read-own-places.ts';
import { UnreadablePlaceError } from './unreadable-place-error.ts';

// The keeper of your own places, which the features that have them keep.
export function makeOwnKeeper(options: Pick<PlacesOptions, 'own' | 'hostKinds'>): PlaceListKeeper {
  return async (wired, held) => {
    const place = match(parseHeldPlace(held, options.hostKinds))
      .with({ kind: 'other' }, () => null)
      .with({ kind: 'unreadable' }, () => {
        throw new UnreadablePlaceError(held.kind);
      })
      .with({ kind: 'place' }, (parsed) => parsed.place)
      .exhaustive();

    if (place === null) {
      return null;
    }

    const covering = collectCoveringTexts(place, 'known');

    const own = await readOwnPlaces(wired, options.own);

    const found = own.find((entry) => covering.includes(entry.text));

    return found === undefined ? null : { sinceSeq: found.sinceSeq };
  };
}
