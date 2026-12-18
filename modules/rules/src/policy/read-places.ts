import type { PolicyInput, WiredRead } from '@heynixie/kernel';
import type { RuledPlace } from '../types.ts';
import type { RulesPolicyConfig } from './types.ts';

// Each place the action reaches, with the names of the lists that hold it.
export function readPlaces(
  wired: WiredRead,
  input: PolicyInput,
  lists: NonNullable<RulesPolicyConfig['placeLists']>,
): Promise<readonly RuledPlace[]> {
  return Promise.all(
    input.impact.destinations.map(async (place) => {
      const held = await Promise.all(
        Object.entries(lists).map(async ([name, readIsListed]) => {
          const isListed = await readIsListed(wired, place, input);

          return isListed ? [name] : [];
        }),
      );

      return { kind: place.kind, id: place.id, lists: held.flat() };
    }),
  );
}
