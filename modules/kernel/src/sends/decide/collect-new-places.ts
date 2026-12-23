import type { ContactPlace, JudgedImpact } from '../../types.ts';

type Places = JudgedImpact['contacts'];

// The places a send would go to now that the approved card didn't name, in words for the card that
// asks again. The same origin in another range is another place.
export function collectNewPlaces(now: Places, approved: Places): readonly string[] {
  if (now === 'any') {
    return approved === 'any' ? [] : ['any site'];
  }

  return now.filter((place) => !isApproved(place, approved)).map((place) => describePlace(place));
}

function isApproved(place: ContactPlace, approved: Places): boolean {
  // A card that says any site says nothing of the user's own network.
  return approved === 'any'
    ? place.within === null
    : approved.some((named) => named.origin === place.origin && named.within === place.within);
}

function describePlace(place: ContactPlace): string {
  return place.within === null ? place.origin : `${place.origin}, at an address in ${place.within}`;
}
