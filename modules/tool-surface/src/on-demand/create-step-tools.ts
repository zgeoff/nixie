import { OWN_TOOL_NAMES, TOOL_SEARCH_NAME } from '@heynixie/agent';
import type { ToolOutcome, ToolStep, ToolSurface, ToolUse } from '@heynixie/agent';
import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import { buildToolSpecs } from '../list/build-tool-specs.ts';
import { collectToolGroups } from '../list/collect-tool-groups.ts';
import { buildInvalidOutcome } from '../results/build-invalid-outcome.ts';
import { runToolUse } from '../results/run-tool-use.ts';
import { LOADING_SEARCH_DESCRIPTION, LOADING_SEARCH_INPUT } from '../search/constants.ts';
import type { SurfaceParts } from '../types.ts';
import { readChangedForm } from './read-changed-form.ts';
import { readRegular } from './read-regular.ts';
import { runLoadingSearch } from './run-loading-search.ts';

// The tools of a model whose list a search adds to: those that start loaded, those that were loaded
// before, and the search. A model that takes no tool later holds every tool from the start.
export function createStepTools(parts: SurfaceParts, step: ToolStep): ToolSurface {
  const useTool = (use: ToolUse) => runHeldUse(parts, step, use);

  const loadingSearch = {
    name: TOOL_SEARCH_NAME,
    description: LOADING_SEARCH_DESCRIPTION,
    inputSchema: parts.host.words.buildSchema(z.toJSONSchema(LOADING_SEARCH_INPUT)),
  };

  return {
    readTools: async (asked) => {
      const offered = await readRegular(parts, step, asked.wired);

      const listings = offered.map((tool) => tool.listing);

      if (!asked.canLoad) {
        return { loaded: buildToolSpecs(parts, listings), carried: [], groups: [] };
      }

      const loaded = offered.filter((tool) => tool.startsLoaded).map((tool) => tool.listing);

      const carried = [...new Set(asked.carried)].flatMap(
        (name) =>
          offered.find((tool) => !tool.startsLoaded && tool.listing.toolName === name)?.listing ??
          [],
      );

      const held = new Set([...loaded, ...carried].map((listing) => listing.toolName));

      return {
        loaded: [...buildToolSpecs(parts, loaded), loadingSearch],
        carried: buildToolSpecs(parts, carried),
        groups: collectToolGroups(listings, held, parts.options.ownerName),
      };
    },
    use: useTool,
    findOperation: (name) =>
      OWN_TOOL_NAMES.has(name)
        ? null
        : (parts.tools.findTool(step.capability, name)?.operation ?? null),
  };
}

// Runs a tool use when the model held the tool as it asked. When nixie can't tell what the model held,
// the operation's own checks still stand.
async function runHeldUse(parts: SurfaceParts, step: ToolStep, use: ToolUse): Promise<ToolOutcome> {
  const loaded = use.loaded?.find((tool) => tool.name === use.name);
  const isHeld = use.loaded === null || loaded !== undefined;

  if (use.name === TOOL_SEARCH_NAME) {
    return isHeld
      ? runLoadingSearch(parts, step, use)
      : buildInvalidOutcome(`You have no tool named ${use.name}.`);
  }

  if (!isHeld && parts.tools.findTool(step.capability, use.name) !== null) {
    return buildInvalidOutcome(
      `${use.name} is a deferred tool that no search has loaded, so it did not run. ` +
        `Call ${TOOL_SEARCH_NAME} to load it, then call it again.`,
    );
  }

  const outcome = await runToolUse(parts, step, use);

  if (outcome.kind !== 'invalid' || loaded === undefined) {
    return outcome;
  }

  // Nothing ran, and the refusal has its words, so a form that can't be read holds nothing up.
  const settled = await toSettledResult(readChangedForm(parts, step, loaded));

  const form = settled.status === 'fulfilled' ? settled.value : null;

  return form === null
    ? outcome
    : {
        ...outcome,
        text: `${outcome.text}\n\nThis tool has changed since it was loaded. Its form now:\n${form}`,
      };
}
