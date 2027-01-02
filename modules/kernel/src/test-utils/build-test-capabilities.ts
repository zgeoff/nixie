import { collectServices } from '../host/collect-services.ts';
import type { Feature, Service, TableFacts } from '../types.ts';
import { listFixedOperations } from './list-fixed-operations.ts';

// A table that fits the features and services exactly, so a test's host starts through the same
// check as a distribution's: a row for each operation there from the start and for each name a
// service's uses install beside them, the callers that each bringer names, and each bringer.
export function buildTestCapabilities(
  features: readonly Feature[],
  services: readonly Service[] = [],
): TableFacts {
  const collected = collectServices(services, features);

  // Services that start refuses install nothing, so their refusal is what the test sees.
  const rowNames = collected.kind === 'refused' ? [] : collected.rowNames;

  return {
    forKind: () => listFixedOperations(features, services),
    rows: [...listFixedOperations(features, services), ...rowNames],
    callers: features.flatMap((feature) => feature.usableBy),
    bringers: features.flatMap((feature) =>
      feature.features === null ? [] : [{ name: feature.name, usableBy: feature.usableBy }],
    ),
  };
}
