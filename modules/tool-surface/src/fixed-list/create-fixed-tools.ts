import { TOOL_SEARCH_NAME } from '@heynixie/agent';
import type { ToolOutcome, ToolStep, ToolSurface, ToolUse } from '@heynixie/agent';
import { toSettledResult } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { buildToolSpecs } from '../list/build-tool-specs.ts';
import { readOffered } from '../list/read-offered.ts';
import { buildInvalidOutcome } from '../results/build-invalid-outcome.ts';
import { runToolUse } from '../results/run-tool-use.ts';
import { FIXED_SEARCH_INPUT } from '../search/constants.ts';
import type { SurfaceParts } from '../types.ts';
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
export function createFixedTools(parts: SurfaceParts, step: ToolStep): ToolSurface {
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
      .with(TOOL_CALL_NAME, () => runToolCall(parts, step, use))
      .otherwise(() => runUncutUse(parts, step, use));

  return {
    readTools: async (asked) => {
      const offered = await readOffered(parts, step, asked.wired);

      // An operation whose tool shares a name with one of these is left to the search.
      const loaded = offered
        .filter((tool) => tool.startsLoaded && !ownNames.has(tool.listing.toolName))
        .map((tool) => tool.listing);

      held.clear();

      for (const listing of loaded) {
        held.add(listing.toolName);
      }

      return {
        loaded: [...buildToolSpecs(parts, loaded), ...ownTools],
        carried: [],
        groups: [],
      };
    },
    use: useTool,
    findOperation: (name) =>
      ownNames.has(name) ? null : (parts.tools.findTool(step.capability, name)?.operation ?? null),
  };
}

// Runs the tool that the call names as if the model had used it, so the gate, the rules and a card
// see its operation.
function runToolCall(parts: SurfaceParts, step: ToolStep, use: ToolUse): Promise<ToolOutcome> {
  const asked = TOOL_CALL_INPUT.safeParse(use.input);

  return asked.success
    ? runUncutUse(parts, step, { ...use, name: asked.data.name, input: asked.data.input ?? {} })
    : Promise.resolve(buildInvalidOutcome('Give the name of a tool, and its input as an object.'));
}

// Runs one tool use, unless its signal has aborted by the time it would act. An action that its key
// already began still gives its result.
async function runUncutUse(
  parts: SurfaceParts,
  step: ToolStep,
  use: ToolUse,
): Promise<ToolOutcome> {
  const heard = { isCut: false };

  const uncut: ToolStep = {
    ...step,
    act: async (key, operation, input) => {
      if (!use.signal.aborted) {
        return step.act(key, operation, input);
      }

      const began = await step.findAction(key, operation);

      heard.isCut = began === null;

      return began ?? { kind: 'stopped', hasBegun: false };
    },
  };

  const settled = await toSettledResult(runToolUse(parts, uncut, use));

  // Nothing ran, whether or not nixie could word that.
  if (heard.isCut) {
    return {
      kind: 'interrupted',
      text: 'This call did not run: it was interrupted.',
      isError: true,
      sources: [],
      isPrivate: false,
    };
  }

  if (settled.status === 'rejected') {
    throw settled.reason;
  }

  return settled.value;
}
