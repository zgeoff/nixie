import type { JsonObject } from '@heynixie/kernel';
import { buildCanonicalJSON } from '../tools/build-canonical-json.ts';
import type { Listing } from '../types.ts';

// Whether two listings hold the same, in whatever order the server gives its tools.
export function isSameListing(left: Listing, right: Listing): boolean {
  return toText(left) === toText(right);
}

function toText(listing: Listing): string {
  return buildCanonicalJSON([
    listing.protocol,
    toSortedTexts(listing.tools.map((tool) => ({ ...tool }))),
    toSortedTexts(listing.leftOut.map((tool) => ({ ...tool }))),
  ]);
}

function toSortedTexts(entries: readonly JsonObject[]): readonly string[] {
  return entries.map((entry) => buildCanonicalJSON(entry)).toSorted();
}
