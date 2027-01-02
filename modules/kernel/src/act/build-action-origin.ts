import { isBroughtAllowed } from '../authoring/is-brought-allowed.ts';
import { isUseAllowed } from '../authoring/is-use-allowed.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperations } from '../kernel-parts.ts';
import type { ActionOrigin } from '../types.ts';
import type { ActionAsker } from './types.ts';

// The caller as an operation's own code sees it. What it holds comes from the reach and the limits
// the caller had as it asked, and from what is installed now. No rule is asked.
export function buildActionOrigin(
  operations: InstalledOperations,
  asker: ActionAsker,
): ActionOrigin {
  const isReached = (operation: string): boolean => {
    const installed = operations.get(operation);

    if (installed === undefined) {
      return false;
    }

    const broughtBy = installed.broughtBy;

    if (broughtBy === null) {
      return asker.reach.includes(operation);
    }

    return (
      (asker.reach.includes(operation) ||
        asker.reach.some((name) => operations.findBringer(name) === broughtBy)) &&
      isBroughtAllowed(asker.onlyUses, { ...installed, broughtBy })
    );
  };

  return {
    actor: asker.actor,
    ...(asker.work === undefined ? {} : { work: asker.work }),
    cause: asker.cause,
    onlyUses: asker.onlyUses,
    mayUse: (operation: string, uses: readonly SubjectRef[] = []) =>
      isReached(operation) && uses.every((used) => isUseAllowed(asker.onlyUses, used)),
  };
}
