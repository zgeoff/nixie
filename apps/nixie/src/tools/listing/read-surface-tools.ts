import type { OfferedTool, ToolSpec } from '@heynixie/agent';
import type { Listing, UntypedCapability } from '@heynixie/kernel';
import { buildToolSchema } from '../schema/build-tool-schema.ts';
import { fillTriggerFields } from '../schema/fill-trigger-fields.ts';
import type { ToolSurfaceOptions } from '../types.ts';

// A tool as the model has it, and the operation behind it.
export interface SurfaceTool {
  readonly spec: ToolSpec;
  readonly listing: Listing;

  // null for an operation the model reads in its own shape.
  readonly offered: OfferedTool | null;
}

// The tools of one capability now, in the order of its operations. An offered tool whose name an
// earlier tool has is left out, so nothing from outside takes the name of a tool of nixie's.
export async function readSurfaceTools(
  options: ToolSurfaceOptions,
  capability: Pick<UntypedCapability, 'list' | 'onlyUses'>,
): Promise<readonly SurfaceTool[]> {
  const zone = options.zone();
  const triggers = options.triggers?.() ?? [];
  const listings = capability.list();

  const names = new Set(listings.map((listing) => listing.toolName));

  const tools: SurfaceTool[] = [];

  for (const listed of listings) {
    const listing = { ...listed, input: fillTriggerFields(listed.input, triggers) };
    const isDeferred = options.loaded?.includes(listing.operation) === false;
    const offer = options.offers?.[listing.operation];

    if (offer === undefined) {
      tools.push({
        spec: {
          name: listing.toolName,
          description: listing.description,
          inputSchema: buildToolSchema(listing.input, zone),
          ...(isDeferred ? { isDeferred } : {}),
        },
        listing,
        offered: null,
      });

      continue;
    }

    for (const offered of await offer(capability.onlyUses)) {
      if (offered.name !== listing.toolName && names.has(offered.name)) {
        continue;
      }

      names.add(offered.name);

      tools.push({
        spec: {
          name: offered.name,
          description: offered.description,
          inputSchema: buildToolSchema(offered.inputSchema, zone),
          ...(isDeferred ? { isDeferred } : {}),
        },
        listing,
        offered,
      });
    }
  }

  return tools;
}
