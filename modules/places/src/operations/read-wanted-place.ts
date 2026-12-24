import type { ReadTx } from '@heynixie/kernel';
import { readOwnPlaces } from '../lists/read-own-places.ts';
import { formatPlace } from '../parse/format-place.ts';
import { parsePlace } from '../parse/parse-place.ts';
import { readRow } from '../state/read-row.ts';
import type { Place, PlaceLevel, PlaceRow, PlacesOptions, PlacesScope } from '../types.ts';
import type { PlaceRefusal } from './place-refusal.ts';

export interface WantedPlace {
  readonly place: Place;

  // the one text of the place, which its entry keeps
  readonly text: string;

  // whether it is one of your own places, which nothing here changes
  readonly isOwn: boolean;

  // its entry on the list, or null
  readonly row: PlaceRow | null;
}

export type ReadPlace =
  | { readonly kind: 'read'; readonly wanted: WantedPlace }
  | { readonly kind: 'refused'; readonly refusal: PlaceRefusal };

interface AskedPlace {
  readonly text: string;
  readonly level: PlaceLevel;
}

// The place that some text names, for an entry at the level, with what the list holds of it now.
export async function readWantedPlace(
  tx: Pick<ReadTx<PlacesScope>, 'db' | 'fingerprint' | 'wired'>,
  options: Pick<PlacesOptions, 'own'>,
  asked: AskedPlace,
): Promise<ReadPlace> {
  const parsed = parsePlace(asked.text, asked.level);

  if (parsed.kind !== 'place') {
    return { kind: 'refused', refusal: { kind: parsed.kind, place: asked.text } };
  }

  const text = formatPlace(parsed.place);

  const own = await readOwnPlaces(tx.wired, options.own);
  const row = await readRow(tx, { text });

  return {
    kind: 'read',
    wanted: {
      place: parsed.place,
      text,
      isOwn: own.some((entry) => entry.text === text),
      row: row ?? null,
    },
  };
}
