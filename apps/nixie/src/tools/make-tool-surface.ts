import type {
  ToolHolder,
  ToolListing,
  ToolOutcome,
  ToolSpec,
  ToolSurfaceFor,
  ToolUse,
} from '@heynixie/agent';
import { readSurfaceTools } from './listing/read-surface-tools.ts';
import { runToolUse } from './run-tool-use.ts';
import { TOOL_SEARCH_SPEC } from './search/constants.ts';
import type { ToolSurfaceOptions } from './types.ts';

const ALL_LOADED: ToolListing = { loaded: [], canLoad: false };

// The regular tools for each thread, generated from the operations its capability reaches. The
// list is read on each call, so an operation added to a reach appears with no change here.
export function makeToolSurface(options: ToolSurfaceOptions): ToolSurfaceFor<ToolHolder> {
  return (thread) => ({
    specs: async (listing = ALL_LOADED) => {
      const tools = await readSurfaceTools(options, thread.capability);

      return pickSpecs(
        tools.map((tool) => tool.spec),
        listing,
      );
    },
    use: makeToolUseRunner(options, thread.capability),
  });
}

// A deferred tool keeps its place and its mark once loaded, so the list never changes part way
// through a transcript and the provider's cache holds.
function pickSpecs(specs: readonly ToolSpec[], listing: ToolListing): readonly ToolSpec[] {
  if (!listing.canLoad) {
    return specs.map((spec) => toLoadedSpec(spec));
  }

  return specs.some((spec) => spec.isDeferred === true) ? [...specs, TOOL_SEARCH_SPEC] : specs;
}

function toLoadedSpec(spec: ToolSpec): ToolSpec {
  const { isDeferred: _, ...loaded } = spec;

  return loaded;
}

function makeToolUseRunner(
  options: ToolSurfaceOptions,
  capability: ToolHolder['capability'],
): (toolUse: ToolUse) => Promise<ToolOutcome> {
  return (toolUse) => runToolUse(options, capability, toolUse);
}
