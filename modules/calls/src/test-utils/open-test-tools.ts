import type { ToolListOptions, ToolOutcome, ToolStep, ToolSurface } from '@heynixie/agent';
import type { ActionResult } from '@heynixie/kernel';
import type { OverLimit } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';

// The item that a tool's instructions show, which a use must have seen first.
const HOE_INSTRUCTIONS = 'garden:hoe@1';

export function openTestTools(step: ToolStep, options?: ToolListOptions): ToolSurface {
  invariant(options?.list === 'fixed', 'the call asks for the fixed tool surface');

  const runUse: ToolSurface['use'] = async (use) => {
    if (use.name === 'garden.hoe' && !use.seenItems.includes(HOE_INSTRUCTIONS)) {
      return {
        kind: 'gated',
        text: 'Read this first: hoe between the rows.',
        isError: false,
        sources: [],
        shownItems: [HOE_INSTRUCTIONS],
      };
    }

    const result = await step.act(use.toolUseID, use.name, use.input, { signal: use.signal });

    const done = result.kind === 'done' ? JSON.stringify(z.json().parse(result.value)) : null;

    const refused =
      result.kind === 'refused' ? JSON.stringify(z.json().parse(result.refusal)) : null;

    return {
      kind: result.kind,
      text: done ?? refused ?? result.kind,
      isError: done === null,

      // As the agent's own tools give them: a refusal can't say what it copied.
      sources: pickSources(result),
      ...('actionID' in result ? { actionID: result.actionID } : {}),
    };
  };

  return {
    has: () => true,
    findOperationName: (name) => name,
    readTools: async (asked) => {
      const listings = await step.capability.listOffered(asked.wired);

      const loaded = listings.filter((listing) => listing.operation === 'calls.goodbye');

      return {
        loaded: loaded.map((listing) => ({
          name: listing.operation,
          description: listing.description,
          inputSchema: {},
        })),
        carried: [],
        groups: [],
      };
    },
    use: runUse,
  };
}

function pickSources(result: ActionResult | OverLimit): ToolOutcome['sources'] {
  return result.kind === 'done' ? (result.sources ?? []) : [];
}
