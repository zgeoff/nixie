import { listOperations } from '../authoring/list-operations.ts';
import type { AnyFeature, Service } from '../types.ts';

// Every operation listOperations finds, except those a feature brings now, which take no row.
export function listFixedOperations(
  features: readonly AnyFeature[],
  services: readonly Service[] = [],
): readonly string[] {
  const brought = new Set(
    features
      .flatMap((feature) => feature.features?.() ?? [])
      .flatMap((feature) => Object.keys(feature.operations)),
  );

  return listOperations(features, services)
    .map((listed) => listed.operation)
    .filter((operation) => !brought.has(operation));
}
