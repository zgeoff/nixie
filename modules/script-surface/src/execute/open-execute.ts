import { buildInvalidOutcome } from '@heynixie/agent';
import type { OpenedSurface, SurfaceStep, ToolOutcome, ToolUse } from '@heynixie/agent';
import { EXECUTE_TOOL, RUN_OPERATION, SURFACE_OPERATIONS } from '../constants.ts';
import { buildCatalog } from './build-catalog.ts';
import { runExecute } from './run-execute.ts';
import type { ExecuteParts } from './types.ts';
import { wordRunListing } from './word-run-listing.ts';

// Execute and the two tools that look after what it starts, which the model holds from the start. A
// script finds every other operation by itself, so nothing here searches.
export function openExecute(parts: ExecuteParts): OpenedSurface {
  return {
    forStep: (step) => {
      const useTool = (use: ToolUse): Promise<ToolOutcome> => {
        const operation = findOwn(step, use.name);

        if (operation === null) {
          return Promise.resolve(
            buildInvalidOutcome(
              `You have no tool named ${use.name}. Call it from a script, with ${EXECUTE_TOOL}.`,
            ),
          );
        }

        return operation === RUN_OPERATION ? runExecute(parts, step, use) : step.runToolUse(use);
      };

      return {
        has: (name) => findOwn(step, name) !== null,
        readTools: async (asked) => {
          const offered = await step.readOffered(asked.wired);

          const own = offered
            .map((one) => one.listing)
            .filter((listing) => SURFACE_OPERATIONS.includes(listing.operation));

          const others = own.filter((listing) => listing.operation !== RUN_OPERATION);
          const running = own.find((listing) => listing.operation === RUN_OPERATION);

          // The other two say nothing to a thread that can't start a script.
          if (running === undefined) {
            return { loaded: [], carried: [], groups: [] };
          }

          const callable = await step.listOperations(asked.wired);

          const picked = parts.pickOffered(callable.map((one) => one.listing));
          const worded = wordRunListing(running, picked, parts.abilities);
          const [run, ...rest] = parts.host.buildSpecs([worded, ...others]);
          const catalog = buildCatalog(picked, callable, parts.host);

          return {
            loaded: run === undefined ? rest : [{ ...run, ...catalog }, ...rest],
            carried: [],
            groups: [],
          };
        },
        use: useTool,
        findOperation: (name) => findOwn(step, name),
      };
    },
  };
}

function findOwn(step: SurfaceStep, name: string): string | null {
  const operation = step.findListing(name)?.operation;

  return operation !== undefined && SURFACE_OPERATIONS.includes(operation) ? operation : null;
}
