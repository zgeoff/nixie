import { createPlaces } from '@heynixie/places';
import type { PlacesOptions } from '@heynixie/places';
import type { Actors } from '../start/types.ts';

// The places you know and block. own reads the addresses and numbers that are yours already, such as
// those of your connected accounts. The host of a coding session's repository counts as a host, so a
// block and your yes cover it.
export function buildNixiePlaces(
  actors: Pick<Actors, 'owner' | 'host'>,
  needs: Pick<PlacesOptions, 'own' | 'scrubText'>,
) {
  const places = createPlaces({
    isAssistant: (actor) => actor.id !== actors.owner.id && actor.id !== actors.host.id,
    own: needs.own,
    scrubText: needs.scrubText,
    hostKinds: ['host', 'repository-host'],
  });

  return {
    feature: places.feature,
    lists: { '@known': places.isKnown, '@blocked': places.isBlocked, '@owner': places.isOwn },
    readOffers: places.readOffers,
  };
}
