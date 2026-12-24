import { buildCanonicalJSON } from '../tools/build-canonical-json.ts';
import type { Listing } from '../types.ts';

export function isSameListing(left: Listing, right: Listing): boolean {
  return toText(left) === toText(right);
}

function toText(listing: Listing): string {
  return buildCanonicalJSON([
    listing.protocol,
    listing.tools.map((tool) => ({ ...tool })),
    listing.leftOut.map((tool) => ({ ...tool })),
  ]);
}
