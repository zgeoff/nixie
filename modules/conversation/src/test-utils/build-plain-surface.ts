import type { AgentSurface, SurfaceStep } from '@heynixie/agent';

// Gives the model each operation that its thread is offered as a tool of its own, all loaded.
export function buildPlainSurface(): AgentSurface {
  return {
    operations: [],
    open: (host) => ({
      forStep: (step) => {
        const runUse = (use: Parameters<SurfaceStep['runToolUse']>[0]) => step.runToolUse(use);

        return {
          has: (name) => step.findListing(name) !== null,
          readTools: async (asked) => {
            const offered = await step.readOffered(asked.wired);

            return {
              loaded: host.buildSpecs(offered.map((one) => one.listing)),
              carried: [],
              groups: [],
            };
          },
          use: runUse,
          findOperationName: (name) => step.findListing(name)?.operation ?? null,
        };
      },
    }),
  };
}
