import type { Feature } from '../types.ts';

// The subject types that a feature declares as naming one assignment of work.
export function collectWorkTypes(features: readonly Feature[]): ReadonlySet<string> {
  return new Set(
    features.flatMap((feature) =>
      Object.entries(feature.subjects)
        .filter(([, declaration]) => declaration.identifiesWork === true)
        .map(([local]) => `${feature.name}.${local}`),
    ),
  );
}
