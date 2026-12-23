import { addUseProjections } from '../host/add-use-projections.ts';
import { collectServices } from '../host/collect-services.ts';
import { KERNEL_PROJECTIONS } from '../schema/kernel-owner.ts';
import type { Feature, HostPlan } from '../types.ts';

// Every event kind that a projection or a worker of the kernel, a service or a feature names, sorted.
// Pass a plan that never starts, because a service may take what it lists as its running state.
export function listNamedKinds(
  plan: Pick<HostPlan<readonly Feature[]>, 'features' | 'services'>,
): readonly string[] {
  const services = plan.services ?? [];
  const collected = collectServices(services, plan.features);

  if (collected.kind === 'refused') {
    throw new Error(collected.issue);
  }

  const features = addUseProjections(services, collected);

  const projections = [
    ...KERNEL_PROJECTIONS,
    ...features.flatMap((feature) => feature.projections),
    ...features.flatMap((feature) => feature.inMemory),
  ];

  const workers = features.flatMap((feature) => feature.workers);

  const kinds = new Set([
    ...projections.flatMap((projection) => projection.kinds),
    ...workers.flatMap((worker) => worker.wakesOn?.kinds ?? []),
  ]);

  return [...kinds].toSorted();
}
