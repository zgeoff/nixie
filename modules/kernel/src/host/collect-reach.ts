import type { InstalledOperations } from '../kernel-parts.ts';
import { listGrantedWith } from './list-granted-with.ts';

// The names of a grant, then each operation that one of them covers. Only an operation that was there
// from the start is covered, and only by one of its own feature, so no feature adds to the grant of
// another.
export function collectReach(
  operations: Pick<InstalledOperations, 'get' | 'values'>,
  granted: readonly string[],
): readonly string[] {
  const fixed = Object.fromEntries(
    operations
      .values()
      .filter((entry) => entry.broughtBy === null)
      .map((entry) => [entry.name, entry.operation]),
  );

  const covered = granted.flatMap((by) =>
    listGrantedWith(fixed, by).filter(
      (name) => operations.get(name)?.feature === operations.get(by)?.feature,
    ),
  );

  return [...new Set([...granted, ...covered])];
}
