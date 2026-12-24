import type { Listing } from '@heynixie/kernel';
import type { TriggerListing } from '@heynixie/threads';
import { fillTriggerFields } from './fill-trigger-fields.ts';

// The listing with each trigger field filled with what the thread may wait for now, so a time or an
// ID inside a match is translated both ways as any other is.
export function fillListing(listing: Listing, triggers: readonly TriggerListing[]): Listing {
  return {
    ...listing,
    input: fillTriggerFields(listing.input, triggers),
    output: fillTriggerFields(listing.output, triggers),
    refusal: listing.refusal === null ? null : fillTriggerFields(listing.refusal, triggers),
  };
}
