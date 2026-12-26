import type { StoryPart } from './types.ts';

// The paths whose keys are data in each feature's own events, by the feature's name.
export function collectDataKeys(
  parts: readonly StoryPart[],
): ReadonlyMap<string, readonly string[]> {
  const byFeature = Map.groupBy(parts, (part) => part.feature);

  return new Map(
    [...byFeature].map(([feature, own]) => [feature, own.flatMap((part) => part.dataKeys ?? [])]),
  );
}
