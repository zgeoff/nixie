import type { WiredRead } from '@heynixie/kernel';
import type { ToolStep } from '../types.ts';

type Offered = ReturnType<ToolStep['capability']['listOffered']>;

// The step with one listing for each read of the store. A model's list asks for it several times in
// one read, and each asks every operation whether it is offered.
export function rememberOffered(step: ToolStep): ToolStep {
  const known = new WeakMap<WiredRead, Offered>();

  return {
    ...step,
    capability: {
      ...step.capability,
      listOffered: (wired) => {
        const listed = known.get(wired) ?? step.capability.listOffered(wired);

        known.set(wired, listed);

        return listed;
      },
    },
  };
}
