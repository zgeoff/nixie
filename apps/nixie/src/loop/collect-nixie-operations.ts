import type { Feature } from '@heynixie/kernel';

type Operations = Feature['operations'];

// The operations that the features declare, each under its name.
export function collectNixieOperations(
  features: readonly Pick<Feature, 'operations'>[],
): Operations {
  return Object.fromEntries(features.flatMap((feature) => Object.entries(feature.operations)));
}
