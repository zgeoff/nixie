import { defineFeature } from '@heynixie/kernel';
import { makeListKeeper } from './lists/make-list-keeper.ts';
import { makeMarkKnownOffer } from './lists/make-mark-known-offer.ts';
import { makeOwnKeeper } from './lists/make-own-keeper.ts';
import { buildBlockPlace } from './operations/build-block-place.ts';
import { buildLiftBlock } from './operations/build-lift-block.ts';
import { buildListPlaces } from './operations/build-list-places.ts';
import { buildMarkPlace } from './operations/build-mark-place.ts';
import { buildProposeContact } from './operations/build-propose-contact.ts';
import { buildProposePlaces } from './operations/build-propose-places.ts';
import { buildRemovePlace } from './operations/build-remove-place.ts';
import { buildRenamePlace } from './operations/build-rename-place.ts';
import { PLACE_MIGRATIONS } from './schema/place-migrations.ts';
import { placesProjection } from './state/places-projection.ts';
import { readIsBlockedEntry } from './state/read-is-blocked-entry.ts';
import type { PlacesOptions, PlacesTables } from './types.ts';

// The places you know and the ones nixie must never reach. Rules reads them as lists and decides, so
// an entry allows nothing by itself. Each call builds its own kit, so every host installs a fresh
// feature.
export function createPlaces(options: PlacesOptions) {
  const kit = defineFeature<PlacesTables>()({
    name: 'places',
    subjects: { place: { shortIDPrefix: 'plc' } },
    migrations: PLACE_MIGRATIONS,
    uses: {},
  });

  const feature = kit.feature({
    about: 'keep the places {{ owner.name }} knows and the ones nixie must never reach.',
    operations: {
      'places.list': kit.operation(buildListPlaces(options)),
      'places.mark': kit.operation(buildMarkPlace(options)),
      'places.block': kit.operation(buildBlockPlace(options)),
      'places.propose': kit.operation(buildProposePlaces(options)),
      'places.propose-contact': kit.operation(buildProposeContact(options)),
      'places.rename': kit.operation(buildRenamePlace(options)),
      'places.remove': kit.operation(buildRemovePlace(options)),
      'places.lift-block': kit.operation(buildLiftBlock(options)),
    },
    projections: [kit.projection(placesProjection)],
    forgetWidens: readIsBlockedEntry,
  });

  return {
    feature,

    // Each fits a list that a rule names: @known, @blocked and @owner.
    isKnown: makeListKeeper(kit, options, 'known'),
    isBlocked: makeListKeeper(kit, options, 'blocked'),
    isOwn: makeOwnKeeper(options),

    // The Mark known choice on a card.
    readOffers: makeMarkKnownOffer(kit, options),
  };
}
