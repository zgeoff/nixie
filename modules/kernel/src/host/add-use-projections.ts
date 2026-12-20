import type { AnyFeature, Service } from '../types.ts';
import type { CollectedServices } from './collect-services.ts';

// Gives each feature the projections its services keep over its own events, so the log opens,
// replays and feeds them as it does the feature's own.
export function addUseProjections(
  services: readonly Service[],
  collected: Extract<CollectedServices, { kind: 'collected' }>,
): readonly AnyFeature[] {
  const added = services.flatMap(
    (service) => service.inMemory?.(collected.uses.get(service.key) ?? []) ?? [],
  );

  return collected.owners.map((feature) => {
    const own = added.filter((entry) => entry.feature === feature.name);

    return own.length === 0
      ? feature
      : { ...feature, inMemory: [...feature.inMemory, ...own.map((entry) => entry.projection)] };
  });
}
