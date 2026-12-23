import type { WiredRead } from '@heynixie/kernel';
import type { RuledPlace } from '../types.ts';
import type { ListKeeper } from './types.ts';

// Each place, with the name of each list that holds it, and for an origin each that holds its host.
export function readPlaces(
  wired: WiredRead,
  places: readonly RuledPlace[],
  lists: Readonly<Record<string, ListKeeper>>,
): Promise<readonly RuledPlace[]> {
  const readLists = async (place: RuledPlace): Promise<readonly string[]> => {
    const held = await Promise.all(
      Object.entries(lists).map(async ([name, keeper]) => {
        const isListed = await keeper(wired, { kind: place.kind, id: place.id });

        return isListed ? [name] : [];
      }),
    );

    return held.flat();
  };

  return Promise.all(
    places.map(async (place) => ({
      kind: place.kind,
      id: place.id,
      ...(place.within === undefined ? {} : { within: place.within }),
      lists: await readLists(place),
      ...(place.kind === 'origin'
        ? { hostLists: await readLists({ kind: 'host', id: new URL(place.id).hostname }) }
        : {}),
    })),
  );
}
