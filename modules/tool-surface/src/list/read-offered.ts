import type { ToolStep } from '@heynixie/agent';
import type { Listing, WiredRead } from '@heynixie/kernel';
import { fillListing } from '../schema/fill-listing.ts';
import type { SurfaceParts } from '../types.ts';
import { isStartingLoaded } from './is-starting-loaded.ts';

export interface OfferedTool {
  // With each trigger field filled with what the thread may wait for now.
  readonly listing: Listing;

  // Whether a list that holds only some of the tools holds this one as it opens.
  readonly startsLoaded: boolean;
}

// The operations to offer a thread now, by tool name. The order depends only on the names, so two
// reads of one list are equal.
export async function readOffered(
  parts: SurfaceParts,
  step: ToolStep,
  wired: WiredRead,
): Promise<readonly OfferedTool[]> {
  const triggers = await parts.options.triggers?.(wired, step.thread.id);
  const offered = await step.capability.listOffered(wired);

  return offered
    .flatMap((listing) => parts.tools.word(listing) ?? [])
    .map((listing) => ({
      listing: fillListing(listing, triggers ?? []),

      // A filled field no longer says that it takes a trigger.
      startsLoaded: isStartingLoaded(parts.options.startsLoaded, listing),
    }))
    .toSorted((first, second) => (first.listing.toolName < second.listing.toolName ? -1 : 1));
}
