import type { ListKeeper } from '../policy/types.ts';

// The keeper of a list that a test fills: each place's ID with the time it joined.
export function buildStubKeeper(joined: ReadonlyMap<string, number>): ListKeeper {
  return (_wired, place) => {
    const sinceMs = joined.get(place.id);
    const held = sinceMs === undefined ? null : { sinceMs };

    return Promise.resolve(held);
  };
}
