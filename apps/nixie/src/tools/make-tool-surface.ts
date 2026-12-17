import type { ToolOutcome, ToolSpec, ToolSurfaceFor, ToolUse } from '@heynixie/agent';
import type { Listing, UntypedCapability } from '@heynixie/kernel';
import { runToolUse } from './run-tool-use.ts';
import { buildToolSchema } from './schema/build-tool-schema.ts';
import type { ToolSurfaceOptions } from './types.ts';

// The regular tools for each thread, generated from the operations its capability reaches. The
// list is read on each call, so an operation added to a reach appears with no change here.
export function makeToolSurface(options: ToolSurfaceOptions): ToolSurfaceFor {
  return (thread) => ({
    specs: () => {
      const zone = options.zone();

      return thread.capability.list().map((listing) => buildToolSpec(listing, zone));
    },
    use: makeToolUseRunner(options, thread.capability),
  });
}

function buildToolSpec(listing: Listing, zone: string): ToolSpec {
  return {
    name: listing.toolName,
    description: listing.description,
    inputSchema: buildToolSchema(listing.input, zone),
  };
}

function makeToolUseRunner(
  options: ToolSurfaceOptions,
  capability: UntypedCapability,
): (toolUse: ToolUse) => Promise<ToolOutcome> {
  return (toolUse) => runToolUse(options, capability, toolUse);
}
