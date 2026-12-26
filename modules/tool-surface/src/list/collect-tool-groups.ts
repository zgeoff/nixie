import { collectAreas } from '@heynixie/agent';
import type { ToolGroup } from '@heynixie/agent';
import type { Listing } from '@heynixie/kernel';

// A group for each area of the listings, with the names of the tools that the model doesn't hold.
export function collectToolGroups(
  listings: readonly Listing[],
  held: ReadonlySet<string>,
  ownerName: string,
): readonly ToolGroup[] {
  return collectAreas(listings, ownerName).map((area) => ({
    name: area.name,
    about: area.about,
    isFromOutside: area.isFromOutside,
    waiting: area.listings
      .map((listing) => listing.toolName)
      .filter((toolName) => !held.has(toolName)),
  }));
}
