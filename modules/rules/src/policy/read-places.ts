import type { WiredRead } from '@heynixie/kernel';
import { normalizeAddress } from '../match/normalize-address.ts';
import type { HeldList, RuledPlace } from '../types.ts';
import type { ListKeeper } from './types.ts';

// Each place, an address in the one form that rules compare, with each list that holds it, and for an
// origin each that holds its host. A list whose keeper throws is there with no place in the log, because
// the place may be on it.
export function readPlaces(
  wired: WiredRead,
  places: readonly RuledPlace[],
  lists: Readonly<Record<string, ListKeeper>>,
): Promise<readonly RuledPlace[]> {
  const readLists = async (place: RuledPlace): Promise<readonly HeldList[]> => {
    const held = await Promise.all(
      Object.entries(lists).map(([name, keeper]) =>
        readList(name, () => keeper(wired, { kind: place.kind, id: place.id })),
      ),
    );

    return held.flat();
  };

  // A feature may write any text as a destination, also of the kind origin.
  const readHostLists = async (place: RuledPlace): Promise<Pick<RuledPlace, 'hostLists'>> => {
    const host = place.kind === 'origin' ? URL.parse(place.id)?.hostname : undefined;

    return host === undefined ? {} : { hostLists: await readLists({ kind: 'host', id: host }) };
  };

  const readPlace = async (written: RuledPlace): Promise<RuledPlace> => {
    const place = toComparedPlace(written);

    return {
      kind: place.kind,
      id: place.id,
      ...(place.within === undefined ? {} : { within: place.within }),
      lists: await readLists(place),
      ...(await readHostLists(place)),
    };
  };

  return Promise.all(places.map((place) => readPlace(place)));
}

async function readList(
  name: string,
  readHeld: () => ReturnType<ListKeeper>,
): Promise<readonly HeldList[]> {
  try {
    const held = await readHeld();

    return held === null ? [] : [{ name, sinceSeq: held.sinceSeq }];
  } catch {
    return [{ name, sinceSeq: null }];
  }
}

// A condition and the keeper of a list read the same form that a rule's own names meet.
function toComparedPlace(place: RuledPlace): RuledPlace {
  return place.kind === 'address' ? { ...place, id: normalizeAddress(place.id) } : place;
}
