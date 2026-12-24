import type { ToolStep } from '../types.ts';

// The step as if its thread could run none of these operations.
export function hideOperations(step: ToolStep, operations: readonly string[]): ToolStep {
  return {
    ...step,
    capability: {
      ...step.capability,
      listOffered: async (wired) => {
        const offered = await step.capability.listOffered(wired);

        return offered.filter((listing) => !operations.includes(listing.operation));
      },
      findListing: (name) => {
        const found = step.capability.findListing(name);

        return found === null || operations.includes(found.operation) ? null : found;
      },
    },
  };
}
