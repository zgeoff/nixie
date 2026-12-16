import { bundle } from './bundle.ts';
import type { LeafOf, Part, Plan, PlanOptions } from './types.ts';

// Declares an assistant from inert values: its store, policy and parts. Nothing opens or runs
// until start.
export function plan<const Ps extends readonly Part[]>(
  options: PlanOptions<Ps>,
): Plan<LeafOf<Ps[number]>> {
  const flat = bundle({ features: options.features });

  return Object.freeze({
    ...options,
    features: flat.features,
    resources: flat.resources.filter((resource) => resource !== options.store),
    workers: flat.workers,
  });
}
