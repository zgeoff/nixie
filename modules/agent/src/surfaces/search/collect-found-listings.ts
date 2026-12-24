import type { Listing } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { DEFAULT_SEARCH_LIMIT } from './constants.ts';
import { pickSearchMatches } from './pick-search-matches.ts';

export interface ListingSearch {
  readonly query: string;

  // Left out, it is the default.
  readonly limit?: number | undefined;
}

// The listings that a search in words asks for, best match first. Every surface looks up what it left
// out with this, so a model finds the same operations whichever one it uses.
export function collectFoundListings(
  listings: readonly Listing[],
  asked: ListingSearch,
): readonly Listing[] {
  const names = pickSearchMatches(
    asked.query,
    listings.map((listing) => toSearchable(listing)),
    asked.limit ?? DEFAULT_SEARCH_LIMIT,
  );

  return names.flatMap((name) => listings.find((listing) => listing.toolName === name) ?? []);
}

function toSearchable(listing: Listing) {
  const properties = listing.input['properties'];

  return {
    name: listing.toolName,
    description: listing.description,
    argumentNames: isRecord(properties) ? Object.keys(properties) : [],
    about: listing.group.about,
  };
}
