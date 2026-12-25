import type { ToolOutcome, ToolStep, ToolSurface } from '@heynixie/agent';
import type { ActionResult } from '@heynixie/kernel';
import type { OverLimit } from '@heynixie/threads';
import { z } from 'zod';

// The item that a tool's instructions show, which a use must have seen first.
const HOE_INSTRUCTIONS = 'garden:hoe@1';

// Every offered operation under its own name, and one whose instructions the model has to read first.
// The words are plain, because the app's tests cover the real ones.
export function openTestTools(step: ToolStep): ToolSurface {
  const runUse: ToolSurface['use'] = async (use) => {
    if (use.name === 'garden.hoe' && !use.seenItems.includes(HOE_INSTRUCTIONS)) {
      return {
        kind: 'gated',
        text: 'Read this first: hoe between the rows.',
        isError: false,
        sources: [],
        isPrivate: false,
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
      isPrivate: false,
      ...('actionID' in result ? { actionID: result.actionID } : {}),
    };
  };

  return {
    has: () => true,
    findOperationName: (name) => name,
    readTools: async (asked) => {
      const listings = await step.capability.listOffered(asked.wired);

      return {
        loaded: listings.map((listing) => ({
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
  if (result.kind === 'refused') {
    return 'untraced';
  }

  return result.kind === 'done' ? (result.sources ?? 'untraced') : [];
}
