import { listOperations } from '../authoring/list-operations.ts';
import type { AnyFeature, Service } from '../types.ts';

// Every operation listOperations finds, except those a feature brings now, which take no row. A
// fixed operation keeps its row when a brought feature names it too, as the host keeps the fixed one.
export function listFixedOperations(
  features: readonly AnyFeature[],
  services: readonly Service[] = [],
): readonly string[] {
  const fixed = features.map((feature) => ({ ...feature, features: null }));

  return listOperations(fixed, services).map((listed) => listed.operation);
}
