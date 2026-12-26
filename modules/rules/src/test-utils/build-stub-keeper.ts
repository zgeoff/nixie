import type { ListKeeper } from '../policy/types.ts';

// The keeper of a list that a test fills: each place's ID with the seq of the event that put it there.
export function buildStubKeeper(joined: ReadonlyMap<string, number>): ListKeeper {
  return (_wired, place) => {
    const sinceSeq = joined.get(place.id);
    const held = sinceSeq === undefined ? null : { sinceSeq };

    return Promise.resolve(held);
  };
}
