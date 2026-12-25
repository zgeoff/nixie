import type { TaskParts } from '../types.ts';

// The places asked for that none of the others covers. With no rules, no place covers another.
export function collectUncoveredPlaces(
  parts: Pick<TaskParts, 'options'>,
  asked: readonly string[],
  had: readonly string[],
): readonly string[] {
  return (
    parts.options.rules?.collectWiderPlaces(asked, had) ??
    asked.filter((place) => !had.includes(place))
  );
}
