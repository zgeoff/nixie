import { isDeepStrictEqual } from 'node:util';

// Whether every profile of a model has the same price, because nixie keeps one for a model. One with
// no price counts too, because another profile's price may not be what it costs.
export function hasOnePrice(profiles: readonly Readonly<Record<string, unknown>>[]): boolean {
  return profiles.every((profile) => isDeepStrictEqual(profile['prices'], profiles[0]?.['prices']));
}
