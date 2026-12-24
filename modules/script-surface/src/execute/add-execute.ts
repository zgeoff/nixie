import type { AssistantTools, ToolList, ToolOutcome, ToolStep, ToolUse } from '@heynixie/agent';
import { EXECUTE_TOOL, RUN_OPERATION } from '../constants.ts';
import { runExecute } from './run-execute.ts';
import type { ExecuteParts } from './types.ts';

interface NestedUse {
  readonly use: ToolUse;
  outcome: ToolOutcome | null;
}

// Puts execute beside the regular tools, or in their place. A thread that may not run scripts gets the
// tools as they were, or none.
export function addExecute(tools: AssistantTools, parts: ExecuteParts): AssistantTools {
  return {
    wordMessage: tools.wordMessage,
    forStep: (step, options) => {
      const regular = tools.forStep(step, options);

      // A regular tool can start a script too, such as one that calls another by name, so each start goes
      // through the same checks.
      const nested = new Map<string, NestedUse>();

      const surface = tools.forStep(
        {
          ...step,
          act: async (key, operation, input) => {
            const held = nested.get(key);

            if (operation !== RUN_OPERATION || held === undefined) {
              return step.act(key, operation, input);
            }

            const use = { ...held.use, name: EXECUTE_TOOL, input, loaded: null };

            held.outcome = await runExecute(parts, step, regular, use);

            return { kind: 'stopped', hasBegun: true };
          },
        },
        options,
      );

      const useRegular = async (use: ToolUse): Promise<ToolOutcome> => {
        const held: NestedUse = { use, outcome: null };

        nested.set(use.toolUseID, held);

        try {
          const outcome = await surface.use(use);

          return held.outcome ?? outcome;
        } finally {
          nested.delete(use.toolUseID);
        }
      };

      const useTool = (use: ToolUse): Promise<ToolOutcome> => {
        const isHeld = use.loaded === null || use.loaded.some((tool) => tool.name === use.name);

        // A model may call a tool by its operation's name too.
        if (isHeld && step.capability.findListing(use.name)?.operation === RUN_OPERATION) {
          return runExecute(parts, step, regular, use);
        }

        return parts.isAlone === true
          ? Promise.resolve(buildUnknownTool(use.name))
          : useRegular(use);
      };

      return {
        readTools: (asked) =>
          parts.isAlone === true
            ? Promise.resolve(buildAloneList(parts, step))
            : surface.readTools(asked),
        use: useTool,
        findOperation: (name) => {
          if (name === EXECUTE_TOOL) {
            return step.capability.findListing(EXECUTE_TOOL)?.operation ?? null;
          }

          return parts.isAlone === true ? null : surface.findOperation(name);
        },
      };
    },
  };
}

function buildUnknownTool(name: string): ToolOutcome {
  return {
    kind: 'invalid',
    text: `You have no tool named ${name}. Call it from a script, with ${EXECUTE_TOOL}.`,
    isError: true,
    sources: [],
    isPrivate: false,
  };
}

function buildAloneList(parts: ExecuteParts, step: ToolStep): ToolList {
  const listing = step.capability.findListing(EXECUTE_TOOL);

  return {
    loaded:
      listing === null
        ? []
        : [
            {
              name: listing.toolName,
              description: listing.description,
              inputSchema: parts.host.words.buildSchema(listing.input),
            },
          ],
    carried: [],
    groups: [],
  };
}
