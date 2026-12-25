import { OWN_TOOL_NAMES, TOOL_SEARCH_NAME, buildInvalidOutcome } from '@heynixie/agent';
import type { SurfaceHost, SurfaceStep, ToolOutcome, ToolSurface, ToolUse } from '@heynixie/agent';
import { z } from 'zod';
import { collectToolGroups } from '../list/collect-tool-groups.ts';
import { LOADING_SEARCH_DESCRIPTION, LOADING_SEARCH_INPUT } from '../search/constants.ts';
import { readRegular } from './read-regular.ts';
import { runLoadingSearch } from './run-loading-search.ts';

// The tools of a model whose list a search adds to: those that start loaded, those that were loaded
// before, and the search. A model that takes no tool later holds every tool from the start.
export function createStepTools(host: SurfaceHost, step: SurfaceStep): ToolSurface {
  const useTool = (use: ToolUse) => runHeldUse(host, step, use);

  const loadingSearch = {
    name: TOOL_SEARCH_NAME,
    description: LOADING_SEARCH_DESCRIPTION,
    inputSchema: host.words.buildSchema(z.toJSONSchema(LOADING_SEARCH_INPUT)),
  };

  return {
    has: (name) => name === TOOL_SEARCH_NAME || step.findListing(name) !== null,
    readTools: async (asked) => {
      const offered = await readRegular(step, asked.wired);

      const listings = offered.map((tool) => tool.listing);

      if (!asked.canLoad) {
        return { loaded: host.buildSpecs(listings), carried: [], groups: [] };
      }

      const loaded = offered.filter((tool) => tool.startsLoaded).map((tool) => tool.listing);

      const carried = [...new Set(asked.carried)].flatMap(
        (name) =>
          offered.find((tool) => !tool.startsLoaded && tool.listing.toolName === name)?.listing ??
          [],
      );

      const held = new Set([...loaded, ...carried].map((listing) => listing.toolName));

      return {
        loaded: [...host.buildSpecs(loaded), loadingSearch],
        carried: host.buildSpecs(carried),
        groups: collectToolGroups(listings, held, host.ownerName),
      };
    },
    use: useTool,
    findOperationName: (name) =>
      OWN_TOOL_NAMES.has(name) ? null : (step.findListing(name)?.operation ?? null),
  };
}

// Runs a tool use when the model held the tool as it asked. When nixie can't tell what the model held,
// the operation's own checks still stand.
function runHeldUse(host: SurfaceHost, step: SurfaceStep, use: ToolUse): Promise<ToolOutcome> {
  const isHeld = use.loaded === null || use.loaded.some((tool) => tool.name === use.name);

  if (use.name === TOOL_SEARCH_NAME) {
    return isHeld
      ? runLoadingSearch(host, step, use)
      : Promise.resolve(buildInvalidOutcome(`You have no tool named ${use.name}.`));
  }

  if (!isHeld && step.findListing(use.name) !== null) {
    return Promise.resolve(
      buildInvalidOutcome(
        `${use.name} is a deferred tool that no search has loaded, so it did not run. ` +
          `Call ${TOOL_SEARCH_NAME} to load it, then call it again.`,
      ),
    );
  }

  const canSearch = use.loaded?.some((tool) => tool.name === TOOL_SEARCH_NAME) === true;

  if (canSearch && step.findListing(use.name) === null) {
    return Promise.resolve(
      buildInvalidOutcome(
        `You have no tool named ${use.name}. Search for one with ${TOOL_SEARCH_NAME}.`,
      ),
    );
  }

  return step.runToolUse(use);
}
