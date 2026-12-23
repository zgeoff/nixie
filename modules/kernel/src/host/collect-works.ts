import type { AnyScope, Feature, Worker } from '../types.ts';
import type { NamedService } from './create-host.ts';

// The names of the work that goes outside with no action behind it: each worker that names its
// places, and what each running service lists.
export function collectWorks(
  features: readonly Pick<Feature, 'name' | 'workers'>[],
  services: readonly NamedService[],
): ReadonlySet<string> {
  return new Set([
    ...features.flatMap((feature) => collectWorkerNames(feature.name, feature.workers)),
    ...services.flatMap((service) => [
      ...collectWorkerNames(service.name, service.running.workers ?? []),
      ...(service.running.works ?? []),
    ]),
  ]);
}

function collectWorkerNames(
  owner: string,
  workers: readonly Worker<AnyScope>[],
): readonly string[] {
  return workers
    .filter((worker) => worker.reaches !== undefined)
    .map((worker) => `${owner}.${worker.name}`);
}
