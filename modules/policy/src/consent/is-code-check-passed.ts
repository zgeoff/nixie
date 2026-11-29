import { isPlaceCovered } from '../place/is-place-covered';
import { parsePlace } from '../place/parse-place';
import type { PolicyPlace } from '../types';

export type IsTypedText = (text: string) => boolean;

// Every destination must appear word for word in typed text, or lie inside the one place whose name
// stands alone as a word in typed text. A name that two places share names no one.
export function isCodeCheckPassed(
  destinations: readonly string[],
  places: readonly PolicyPlace[],
  isTyped: IsTypedText,
  isTypedName: IsTypedText,
): boolean {
  const named = collectTypedNames(places, isTypedName);

  return destinations.every(
    (destination) =>
      isTyped(destination) ||
      named.some((place) =>
        isPlaceCovered(place.key, { parsed: parsePlace(destination), raw: destination }),
      ),
  );
}

function collectTypedNames(
  places: readonly PolicyPlace[],
  isTyped: IsTypedText,
): readonly PolicyPlace[] {
  const byName = Map.groupBy(
    places.filter((place) => place.name !== null),
    (place) => place.name,
  );

  return [...byName.entries()].flatMap(([name, held]) =>
    name !== null && held.length === 1 && isTyped(name) ? held : [],
  );
}
