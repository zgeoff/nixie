import type { ToolGroup } from '@heynixie/agent';
import type { Listing } from '@heynixie/kernel';
import { fillOwnerText } from './fill-owner-text.ts';

// A group for each feature or server with a tool among the listings, by name, with the names of those
// that the model doesn't hold.
export function collectToolGroups(
  listings: readonly Listing[],
  held: ReadonlySet<string>,
  ownerName: string,
): readonly ToolGroup[] {
  const names = [...new Set(listings.map((listing) => listing.group.name))].toSorted();

  return names.flatMap((name) => {
    const members = listings.filter((listing) => listing.group.name === name);
    const [first] = members;

    return first === undefined
      ? []
      : [
          {
            name,
            about: pickAbout(first, ownerName),
            isFromOutside: first.isFromOutside,
            waiting: members
              .map((listing) => listing.toolName)
              .filter((toolName) => !held.has(toolName)),
          },
        ];
  });
}

// Words from outside stay as they came, so nothing in them reads as nixie's.
function pickAbout(listing: Listing, ownerName: string): string | null {
  const about = listing.group.about;

  return about === null || listing.isFromOutside ? about : fillOwnerText(about, ownerName);
}
