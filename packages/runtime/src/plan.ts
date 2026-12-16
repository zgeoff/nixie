import { bundle } from './bundle.ts';
import type { LeafOf, Part, Plan, PlanOptions } from './types.ts';

// Declares an assistant from inert values: its store, policy and parts. Nothing opens or runs
// until start. A resource that several leaves hold appears once, in the order of the sorted leaves.
export function plan<const Ps extends readonly Part[]>(
  options: PlanOptions<Ps>,
): Plan<LeafOf<Ps[number]>> {
  const flat = bundle({ features: options.features });

  const resources = new Set(flat.features.flatMap((leaf) => leaf.resources ?? []));

  resources.delete(options.store);

  return Object.freeze({
    ...options,
    features: flat.features,
    resources: [...resources],
    workers: flat.features.flatMap((leaf) => leaf.workers ?? []),
  });
}
