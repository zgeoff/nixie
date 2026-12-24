import type { InstalledOperations } from '../kernel-parts.ts';

// The names of a grant, then each operation that one of them covers. Only an operation that was there
// from the start is covered, and only by one of its own feature, so no feature adds to the grant of
// another.
export function collectReach(
  operations: Pick<InstalledOperations, 'get' | 'values'>,
  granted: readonly string[],
): readonly string[] {
  const names = new Set(granted);

  const covered = operations.values().filter((entry) => {
    const by = entry.operation.grantedWith;

    return (
      by !== undefined &&
      entry.broughtBy === null &&
      names.has(by) &&
      operations.get(by)?.feature === entry.feature
    );
  });

  return [...new Set([...granted, ...covered.map((entry) => entry.name)])];
}
