import type { PolicyInput, WiredRead } from '@heynixie/kernel';
import type { RuledPlace } from '../types.ts';
import type { ListKeeper } from './types.ts';

// Each place, with the name of each list that holds it.
export function readPlaces(
  wired: WiredRead,
  places: PolicyInput['impact']['destinations'],
  lists: Readonly<Record<string, ListKeeper>>,
): Promise<readonly RuledPlace[]> {
  return Promise.all(
    places.map(async (place) => {
      const held = await Promise.all(
        Object.entries(lists).map(async ([name, keeper]) => {
          const isListed = await keeper(wired, place);

          return isListed ? [name] : [];
        }),
      );

      return { kind: place.kind, id: place.id, lists: held.flat() };
    }),
  );
}
