import { buildNixieFeatures } from './build-nixie-features.ts';

// The effects each operation of the distribution's features declares, by operation name, read
// from the features without starting a host. The one-time import checks v1 rules against them
// before it stages anything.
export function collectNixieOperationEffects(): ReadonlyMap<string, readonly string[]> {
  const built = buildNixieFeatures();
  const features = [...built.owners, ...built.features];

  return new Map(
    features.flatMap((feature) => {
      const operations: Readonly<Record<string, { readonly effects?: readonly string[] }>> =
        feature.operations;

      return Object.entries(operations).map(([name, operation]) => [name, operation.effects ?? []]);
    }),
  );
}
