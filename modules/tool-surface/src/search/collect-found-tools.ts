import type { Listing } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import type { z } from 'zod';
import type { OfferedTool } from '../list/read-offered.ts';
import { DEFAULT_SEARCH_LIMIT } from './constants.ts';
import type { LOADING_SEARCH_INPUT } from './constants.ts';
import { pickSearchMatches } from './pick-search-matches.ts';

// The offered tools that a search asks for, best match first.
export function collectFoundTools(
  offered: readonly OfferedTool[],
  asked: z.output<typeof LOADING_SEARCH_INPUT>,
): readonly Listing[] {
  const listings = offered.map((tool) => tool.listing);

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
