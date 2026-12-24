import { isDeepStrictEqual } from 'node:util';
import { isRecord } from '@zgeoff/std';

// Whether one price holds for every profile of a model, because nixie keeps one for a model. A
// profile with no price takes another's only while both go to the same provider behind the model.
export function hasOnePrice(profiles: readonly Readonly<Record<string, unknown>>[]): boolean {
  const pins = new Set(profiles.map((profile) => profile['provider_pin']));

  const prices = profiles.map((profile) => profile['prices']);
  const compared = pins.size > 1 ? prices : prices.filter((each) => isRecord(each));

  return compared.every((each) => isDeepStrictEqual(each, compared[0]));
}
