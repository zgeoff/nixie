import { TOOL_SEARCH_NAME, buildInvalidOutcome } from '@heynixie/agent';
import type { SurfaceStep, ToolOutcome, ToolSurface, ToolUse } from '@heynixie/agent';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { readTools } from '../list/read-tools.ts';
import { FIXED_SEARCH_INPUT } from '../search/constants.ts';
import type { ToolParts } from '../types.ts';
import {
  FIXED_SEARCH_DESCRIPTION,
  TOOL_CALL_DESCRIPTION,
  TOOL_CALL_INPUT,
  TOOL_CALL_NAME,
} from './constants.ts';
import { runToolSearch } from './run-tool-search.ts';

// The tools of a model whose list can't change once it opens, such as one on a phone call: those that
// start loaded, a search, and a tool that uses any other by name. A tool that arrives later is found
// by the search, and works.
export function createFixedTools(parts: ToolParts, step: SurfaceStep): ToolSurface {
  const buildSchema = parts.host.words.buildSchema;

  const ownTools = [
    {
      name: TOOL_SEARCH_NAME,
      description: FIXED_SEARCH_DESCRIPTION,
      inputSchema: buildSchema(z.toJSONSchema(FIXED_SEARCH_INPUT)),
    },
    {
      name: TOOL_CALL_NAME,
      description: TOOL_CALL_DESCRIPTION,
      inputSchema: buildSchema(z.toJSONSchema(TOOL_CALL_INPUT)),
    },
  ];

  const ownNames = new Set(ownTools.map((tool) => tool.name));

  // What the model was given as its list opened. A tool that comes later is not among them, whatever
  // startsLoaded says.
  const held = new Set<string>();

  const useTool = (use: ToolUse) =>
    match(use.name)
      .with(TOOL_SEARCH_NAME, () => runToolSearch(parts, step, { input: use.input, held }))
      .with(TOOL_CALL_NAME, () => runToolCall(step, use))
      .otherwise(() => step.runToolUse(use));

  return {
    has: (name) => ownNames.has(name) || step.findListing(name) !== null,
    readTools: async (asked) => {
      const offered = await readTools(parts.startsLoaded, step, asked.wired);

      // An operation whose tool shares a name with one of these is left to the search.
      const loaded = offered
        .filter((tool) => tool.startsLoaded && !ownNames.has(tool.listing.toolName))
        .map((tool) => tool.listing);

      held.clear();

      for (const listing of loaded) {
        held.add(listing.toolName);
      }

      return {
        loaded: [...parts.host.buildSpecs(loaded), ...ownTools],
        carried: [],
        groups: [],
      };
    },
    use: useTool,
    findOperation: (name) =>
      ownNames.has(name) ? null : (step.findListing(name)?.operation ?? null),
  };
}

// Runs the tool that the call names as if the model had used it, so the gate, the rules and a card
// see its operation.
function runToolCall(step: SurfaceStep, use: ToolUse): Promise<ToolOutcome> {
  const asked = TOOL_CALL_INPUT.safeParse(use.input);

  return asked.success
    ? step.runToolUse({ ...use, name: asked.data.name, input: asked.data.input ?? {} })
    : Promise.resolve(buildInvalidOutcome('Give the name of a tool, and its input as an object.'));
}
