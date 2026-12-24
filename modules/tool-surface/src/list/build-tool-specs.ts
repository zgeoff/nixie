import type { ToolSpec } from '@heynixie/agent';
import type { Listing } from '@heynixie/kernel';
import type { SurfaceParts } from '../types.ts';
import { fillOwnerName } from './fill-owner-name.ts';
import { renderOutsideDescription } from './render-outside-description.ts';

// The listings as tools for a model, in the same order.
export function buildToolSpecs(
  parts: SurfaceParts,
  listings: readonly Listing[],
): readonly ToolSpec[] {
  return listings.flatMap((listing) => {
    const inputSchema = parts.host.words.buildSchema(listing.input);

    return listing.isFromOutside
      ? [
          {
            name: listing.toolName,
            description: renderOutsideDescription(listing.description),
            inputSchema,
          },
        ]
      : fillOwnerName(
          [{ name: listing.toolName, description: listing.description, inputSchema }],
          parts.options.ownerName,
        );
  });
}
