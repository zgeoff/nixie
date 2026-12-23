import type { ToolHolder, ToolOutcome, ToolSpec, ToolSurfaceFor, ToolUse } from '@heynixie/agent';
import type { Listing } from '@heynixie/kernel';
import { runToolUse } from './run-tool-use.ts';
import { buildToolSchema } from './schema/build-tool-schema.ts';
import { fillTriggerFields } from './schema/fill-trigger-fields.ts';
import type { ToolSurfaceOptions, TriggerListing } from './types.ts';

// The regular tools for each thread, generated from the operations its capability reaches. The
// list is read on each call, so an operation added to a reach appears with no change here, and so
// does a trigger the thread may wait for.
export function makeToolSurface(options: ToolSurfaceOptions): ToolSurfaceFor {
  return (thread) => ({
    specs: async (wired) => {
      const zone = options.zone();
      const triggers = options.triggers?.(thread.threadID) ?? [];

      const offered = await thread.capability.listOffered(wired);

      return offered.map((listing) => buildToolSpec(listing, triggers, zone));
    },
    use: makeToolUseRunner(options, thread.capability),
  });
}

function buildToolSpec(
  listing: Listing,
  triggers: readonly TriggerListing[],
  zone: string,
): ToolSpec {
  return {
    name: listing.toolName,
    description: listing.description,
    inputSchema: buildToolSchema(fillTriggerFields(listing.input, triggers), zone),
  };
}

function makeToolUseRunner(
  options: ToolSurfaceOptions,
  capability: ToolHolder['capability'],
): (toolUse: ToolUse) => Promise<ToolOutcome> {
  return (toolUse) => runToolUse(options, capability, toolUse);
}
