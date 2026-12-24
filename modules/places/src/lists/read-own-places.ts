import type { WiredRead } from '@heynixie/kernel';
import { formatPlace } from '../parse/format-place.ts';
import { parsePlace } from '../parse/parse-place.ts';
import type { Place, PlacesOptions } from '../types.ts';

export interface OwnEntry {
  readonly place: Place;
  readonly text: string;
  readonly sinceSeq: number;
}

// Your own places, from each feature that has some, each once. One that nixie can't read is left out,
// because it could match nothing.
export async function readOwnPlaces(
  wired: WiredRead,
  own: PlacesOptions['own'],
): Promise<readonly OwnEntry[]> {
  const listed = await Promise.all(own.map((read) => read(wired)));

  const entries = new Map<string, OwnEntry>();

  for (const one of listed.flat()) {
    const parsed = parsePlace(one.place, 'known');

    if (parsed.kind === 'place') {
      const text = formatPlace(parsed.place);

      entries.set(text, { place: parsed.place, text, sinceSeq: one.sinceSeq });
    }
  }

  return [...entries.values()];
}
