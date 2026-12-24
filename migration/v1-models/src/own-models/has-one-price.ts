import { isDeepStrictEqual } from 'node:util';
import { isRecord } from '@zgeoff/std';

// Whether every profile of a model that has a price has the same one. Two may differ when each is
// pinned to a provider of its own, and nixie keeps one price for a model.
export function hasOnePrice(profiles: readonly Readonly<Record<string, unknown>>[]): boolean {
  const prices = profiles.map((profile) => profile['prices']).filter((each) => isRecord(each));

  return prices.every((each) => isDeepStrictEqual(each, prices[0]));
}
