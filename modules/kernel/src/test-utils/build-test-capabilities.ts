import type { AnyFeature, Service, TableFacts } from '../types.ts';
import { listFixedOperations } from './list-fixed-operations.ts';

// A table that fits the features and services exactly, so a test's host starts through the same
// check as a distribution's: a row for each operation there from the start, the callers that each
// bringer names, and each bringer.
export function buildTestCapabilities(
  features: readonly AnyFeature[],
  services: readonly Service[] = [],
): TableFacts {
  return {
    rows: listFixedOperations(features, services),
    callers: features.flatMap((feature) => feature.usableBy),
    bringers: features.flatMap((feature) =>
      feature.features === null ? [] : [{ name: feature.name, usableBy: feature.usableBy }],
    ),
  };
}
