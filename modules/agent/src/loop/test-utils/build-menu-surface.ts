import type { AgentSurface } from '../../surfaces/types.ts';

interface MenuPick {
  readonly operation: string;
  readonly toolName: string;
  readonly input: object;
}

// A third way to use the operations: one tool, menu_pick, whose description lists what the thread
// may do, and which always does the picked one.
export function buildMenuSurface(pick: MenuPick): AgentSurface {
  return {
    operations: [],
    open: () => ({
      forStep: (step) => {
        const runPick = (use: Parameters<typeof step.runToolUse>[0]) =>
          step.runToolUse({ ...use, name: pick.toolName, input: pick.input });

        return {
          has: (name) => name === 'menu_pick',
          readTools: async (asked) => {
            const offered = await step.readOffered(asked.wired);

            return {
              loaded: [
                {
                  name: 'menu_pick',
                  description: offered.map((one) => one.listing.toolName).join('\n'),
                  inputSchema: {},
                },
              ],
              carried: [],
              groups: [],
            };
          },
          use: runPick,
          findOperationName: () => pick.operation,
        };
      },
    }),
  };
}
