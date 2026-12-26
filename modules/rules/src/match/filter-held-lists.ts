import type { HeldList, RuledAction, RuledPlace } from '../types.ts';

// The action with only the lists of its places that the check keeps.
export function filterHeldLists(
  action: RuledAction,
  isKept: (list: HeldList) => boolean,
): RuledAction {
  const filterPlace = (place: RuledPlace): RuledPlace => ({
    ...place,
    ...(place.lists === undefined ? {} : { lists: place.lists.filter((list) => isKept(list)) }),
    ...(place.hostLists === undefined
      ? {}
      : { hostLists: place.hostLists.filter((list) => isKept(list)) }),
  });

  const impact = action.impact;

  return {
    ...action,
    impact: {
      ...impact,
      destinations: impact.destinations.map((place) => filterPlace(place)),
      contacts:
        impact.contacts === 'any' ? 'any' : impact.contacts.map((place) => filterPlace(place)),
    },
  };
}
