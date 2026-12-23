import type { WireListing } from '@heynixie/contract';

// An operation as a client lists it, with only the fields the contract names, so a field the kernel
// adds to its listing never reaches a client unread.
export function toWireListing(listing: WireListing): WireListing {
  return {
    operation: listing.operation,
    description: listing.description,
    input: listing.input,
    output: listing.output,
    refusal: listing.refusal,
    effects: listing.effects,
  };
}
