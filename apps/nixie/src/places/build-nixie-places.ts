import { createPlaces } from '@heynixie/places';
import type { PlacesOptions } from '@heynixie/places';
import type { Actors } from '../start/types.ts';

// The places you know and block. own reads the addresses that are yours already, such as those of your
// connected accounts. No feature of the distribution acts in a browser, so nothing closes the page.
export function buildNixiePlaces(actors: Pick<Actors, 'owner'>, own: PlacesOptions['own']) {
  const places = createPlaces({ isYou: (actor) => actor.id === actors.owner.id, own });

  return {
    feature: places.feature,
    lists: { '@known': places.isKnown, '@blocked': places.isBlocked, '@owner': places.isOwn },
    readOffers: places.readOffers,
  };
}
