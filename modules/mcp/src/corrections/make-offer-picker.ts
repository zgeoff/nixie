import type { Listing, Offer, PickOffer, ToolCorrections } from '../types.ts';
import { buildOffer } from './build-offer.ts';

const NOTHING: Offer = { tools: [], leftOut: [] };

// Works each listing out once, because the kernel asks for the tools each time it lists what nixie can
// do.
export function makeOfferPicker(corrections: ToolCorrections): PickOffer {
  const built = new WeakMap<Listing, Offer>();

  return (server) => {
    if (server.listing === null) {
      return NOTHING;
    }

    const offer = built.get(server.listing) ?? buildOffer(server, corrections);

    built.set(server.listing, offer);

    return offer;
  };
}
