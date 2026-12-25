import { isDeepStrictEqual } from 'node:util';

// Whether every profile of a model has the same price, because nixie keeps one for a model. One with
// no price counts too: v1 kept a dollar limit off it, and another profile's price would let it in.
export function hasOnePrice(profiles: readonly Readonly<Record<string, unknown>>[]): boolean {
  return profiles.every((profile) => isDeepStrictEqual(profile['prices'], profiles[0]?.['prices']));
}
