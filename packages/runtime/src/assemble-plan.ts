import type { Life } from '@heynixie/core';
import { assemble } from '@heynixie/core';
import type { Leaf, Plan, PlannedApp } from './types.ts';

// Builds the app a plan describes, with no lifecycle: it opens nothing and attaches no worker.
// Throws when a feature's name is malformed or a feature it requires is missing.
export function assemblePlan<L extends Leaf>(planned: Plan<L>, admit?: Life['run']): PlannedApp<L> {
  return assemble({
    policy: planned.policy,
    features: planned.features,
    ...(planned.clock === undefined ? {} : { clock: planned.clock }),
    ...(planned.evaluate === undefined ? {} : { evaluate: planned.evaluate }),
    ...(planned.limits === undefined ? {} : { limits: planned.limits }),
    ...(admit === undefined ? {} : { admit }),
  });
}
