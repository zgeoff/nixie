import { isPlaceCovered } from '../place/is-place-covered';
import { parsePlace } from '../place/parse-place';
import type { PolicyPlace } from '../types';

export type IsTypedText = (text: string) => boolean;

// Every destination must be typed: appear word for word in typed text, or lie inside a place that
// typed text names. Otherwise it must lie inside the one place whose name stands alone as a word in
// typed text. A name that two places share names no one.
export function isCodeCheckPassed(
  destinations: readonly string[],
  places: readonly PolicyPlace[],
  isTyped: IsTypedText,
  isTypedName: IsTypedText,
): boolean {
  const named = collectTypedNames(places, isTypedName);

  return destinations.every(
    (destination) =>
      isTyped(destination) || named.some((place) => isNamedPlaceCovering(place, destination)),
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

// A migrated contact holds its destination as a raw key, so a typed name also reaches the place that
// the raw text names: a site without its port, any leading www, or a subdomain.
function isNamedPlaceCovering(place: PolicyPlace, destination: string): boolean {
  const text = { parsed: parsePlace(destination), raw: destination };

  if (isPlaceCovered(place.key, text)) {
    return true;
  }

  if (place.key.kind !== 'raw') {
    return false;
  }

  const held = parsePlace(place.key.value);

  if (held === null) {
    return false;
  }

  const heldKey = held.kind === 'site' ? { ...held, subdomains: false } : held;

  return isPlaceCovered(heldKey, text);
}
