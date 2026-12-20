import { toBroughtReach } from '../authoring/to-brought-reach.ts';
import type { BroughtReach } from '../authoring/to-brought-reach.ts';
import type { OperationMap } from '../types.ts';
import { listFixedOperations } from './list-fixed-operations.ts';
import type { CapabilityPlan } from './types.ts';

// The reach of every operation the plan installs but the excluded ones, then what each feature
// brings.
export function listAllReach<Ops extends OperationMap>(
  plan: CapabilityPlan,
  exclude: readonly (keyof Ops & string)[],
): readonly ((keyof Ops & string) | BroughtReach)[] {
  const installed = new Set(listFixedOperations(plan.features, plan.services));
  const excluded = new Set<string>(exclude);

  const isGranted = (name: string): name is keyof Ops & string =>
    installed.has(name) && !excluded.has(name);

  const bringers = plan.features.flatMap((feature) =>
    feature.features === null ? [] : [toBroughtReach(feature.name)],
  );

  return [...[...installed].filter((name) => isGranted(name)), ...bringers];
}
