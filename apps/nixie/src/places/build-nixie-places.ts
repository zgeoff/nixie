import { createPlaces } from '@heynixie/places';
import type { Actors } from '../start/types.ts';

// The places you know and block. No feature of the distribution has an account or a number of yours, so
// nothing here is yours already. Nothing closes the page either, although the computer has a browser.
export function buildNixiePlaces(actors: Pick<Actors, 'owner'>) {
  const places = createPlaces({ isYou: (actor) => actor.id === actors.owner.id, own: [] });

  return {
    feature: places.feature,
    lists: { '@known': places.isKnown, '@blocked': places.isBlocked, '@owner': places.isOwn },
    readOffers: places.readOffers,
  };
}
