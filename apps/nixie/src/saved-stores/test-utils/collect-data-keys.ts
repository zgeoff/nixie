import type { StoryPart } from './types.ts';

// The paths whose keys are data in each feature's own events, by the feature's name.
export function collectDataKeys(
  parts: readonly StoryPart[],
): ReadonlyMap<string, readonly string[]> {
  return new Map(parts.map((part) => [part.feature, part.dataKeys ?? []]));
}
