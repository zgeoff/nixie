import { isBroughtAllowed, toBroughtReach } from '@heynixie/kernel';
import type { WiredRead } from '@heynixie/kernel';
import type { Allowed } from '../types.ts';

type InstalledOperation = ReturnType<WiredRead['readInstalled']>['operations'][number];

// Whether what a thread is allowed covers an installed operation. No column names an operation that a
// feature brings, so one is covered by the entry that stands for what the feature brings.
export function canUseOperation(
  allowed: Pick<Allowed, 'operations' | 'onlyUses'>,
  installed: InstalledOperation,
): boolean {
  const broughtBy = installed.broughtBy;

  if (broughtBy === undefined) {
    return allowed.operations.includes(installed.operation);
  }

  return (
    allowed.operations.includes(toBroughtReach(broughtBy)) &&
    isBroughtAllowed(allowed.onlyUses, {
      name: installed.operation,
      feature: installed.group.name,
      broughtBy,
    })
  );
}
