import { collectDestinationTokens } from './collect-destination-tokens';
import { isPublicSuffix } from './is-public-suffix';
import { parsePlacePattern } from './parse-place-pattern';
import type { PlaceKey } from './types';

const placeKinds = new Set(['url', 'email', 'domain', 'telephone']);

// The places that typed text names. A typed domain also names its subdomains, unless it is a public
// suffix, which names that exact name only.
export function collectTypedPlaces(typedTexts: readonly string[]): readonly PlaceKey[] {
  return typedTexts
    .flatMap((text) => collectDestinationTokens(text))
    .filter((token) => placeKinds.has(token.kind))
    .flatMap((token) => {
      const key = parsePlacePattern(token.raw);

      if (key === null) {
        return [];
      }

      return [
        key.kind === 'site' && !isPublicSuffix(key.domain) ? { ...key, subdomains: true } : key,
      ];
    });
}
