import type { InstalledOperation, InstalledOperations } from '../kernel-parts.ts';
import type { Effect } from '../types.ts';

// What is wrong with the effects one action reports, or null. Its own feature's effects must be among
// those the operation declares, and another feature's must be one that feature declares on an
// operation of its own, so a rule never meets a name nobody can look up.
export function findEffectIssue(
  installed: InstalledOperation,
  effects: readonly Effect[],
  operations: InstalledOperations,
): string | null {
  const foreign = effects.filter((effect) => !installed.effects.includes(effect));

  // Most actions report only their own, so skip listing every operation for them.
  if (foreign.length === 0) {
    return null;
  }

  const others = operations.values();
  const stray = foreign.find((effect) => !isFromOther(installed, effect, others));

  return stray === undefined
    ? null
    : `${installed.name} reported the effect ${stray}, which no operation that may report it declares`;
}

function isFromOther(
  installed: InstalledOperation,
  effect: Effect,
  operations: readonly InstalledOperation[],
): boolean {
  return operations.some(
    (other) =>
      other.feature !== installed.feature &&
      effect.startsWith(`${other.feature}.`) &&
      other.effects.includes(effect),
  );
}
