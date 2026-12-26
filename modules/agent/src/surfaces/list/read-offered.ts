import type { WiredRead } from '@heynixie/kernel';
import type { ToolStep } from '../../types.ts';
import { fillListing } from '../../words/schema/fill-listing.ts';
import type { OfferedOperation, OfferingParts } from '../types.ts';
import { isStartingLoaded } from './is-starting-loaded.ts';

// The operations to offer a thread now, by tool name. The order depends only on the names, so two
// reads of one list are equal.
export async function readOffered(
  parts: OfferingParts,
  step: ToolStep,
  wired: WiredRead,
): Promise<readonly OfferedOperation[]> {
  const triggers = await parts.options.triggers?.(wired, step.thread.id);
  const offered = await step.capability.listOffered(wired);

  return offered
    .flatMap((listing) => parts.tools.word(listing, step.capability) ?? [])
    .map((listing) => ({
      listing: fillListing(listing, triggers ?? []),
      startsLoaded: isStartingLoaded(parts.startsLoaded, listing),
    }))
    .toSorted((first, second) => (first.listing.toolName < second.listing.toolName ? -1 : 1));
}
