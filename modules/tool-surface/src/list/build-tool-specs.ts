import type { ToolSpec } from '@heynixie/agent';
import type { Listing } from '@heynixie/kernel';
import type { SurfaceParts } from '../types.ts';
import { fillOwnerName } from './fill-owner-name.ts';

// The listings as tools for a model, in the same order.
export function buildToolSpecs(
  parts: SurfaceParts,
  listings: readonly Listing[],
): readonly ToolSpec[] {
  const specs = listings.map((listing) => ({
    name: listing.toolName,
    description: listing.description,
    inputSchema: parts.host.words.buildSchema(listing.input),
  }));

  return fillOwnerName(specs, parts.options.ownerName);
}
