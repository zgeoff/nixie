import type { Listing } from '@heynixie/kernel';
import { fillOwnerText } from '../../words/render/fill-owner-text.ts';
import type { OfferedArea } from '../types.ts';

// An area for each feature or server with an operation among the listings, by name.
export function collectAreas(
  listings: readonly Listing[],
  ownerName: string,
): readonly OfferedArea[] {
  const groups = Map.groupBy(listings, (listing) => listing.group.name);

  return [...groups]
    .toSorted(([first], [second]) => (first < second ? -1 : 1))
    .flatMap(([name, members]) => {
      const [first] = members;

      return first === undefined
        ? []
        : [
            {
              name,
              about: pickAbout(first, ownerName),
              isFromOutside: first.isFromOutside,
              listings: members,
            },
          ];
    });
}

// Words from outside stay as they came, so nothing in them reads as nixie's.
function pickAbout(listing: Listing, ownerName: string): string | null {
  const about = listing.group.about;

  return about === null || listing.isFromOutside ? about : fillOwnerText(about, ownerName);
}
