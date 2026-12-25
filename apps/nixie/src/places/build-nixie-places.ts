import { createPlaces } from '@heynixie/places';
import type { PlacesOptions } from '@heynixie/places';
import type { Actors } from '../start/types.ts';

// The places you know and block. own reads the addresses and numbers that are yours already, such as
// those of your connected accounts. readIsActing says whether the assistant is using a browser now.
export function buildNixiePlaces(
  actors: Pick<Actors, 'owner'>,
  own: PlacesOptions['own'],
  readIsActing: NonNullable<PlacesOptions['readIsActing']>,
) {
  const places = createPlaces({
    isYou: (actor) => actor.id === actors.owner.id,
    own,
    readIsActing,
  });

  return {
    feature: places.feature,
    lists: { '@known': places.isKnown, '@blocked': places.isBlocked, '@owner': places.isOwn },
    readOffers: places.readOffers,
  };
}
