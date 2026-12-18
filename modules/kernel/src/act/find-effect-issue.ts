import type { InstalledOperation } from '../kernel-parts.ts';
import type { Effect } from '../types.ts';

// What is wrong with the effects one action reports, or null. Its own feature's effects must be among
// those the operation declares, and another feature's must be one that feature declares somewhere, so
// a rule never meets a name nobody can look up.
export function findEffectIssue(
  installed: InstalledOperation,
  effects: readonly Effect[],
  operations: ReadonlyMap<string, InstalledOperation>,
): string | null {
  const undeclared = effects.find(
    (effect) => !installed.effects.includes(effect) && !isFromOther(installed, effect, operations),
  );

  return undeclared === undefined
    ? null
    : `${installed.name} reported the effect ${undeclared}, which no operation that may report it declares`;
}

function isFromOther(
  installed: InstalledOperation,
  effect: Effect,
  operations: ReadonlyMap<string, InstalledOperation>,
): boolean {
  return [...operations.values()].some(
    (other) =>
      other.feature !== installed.feature &&
      effect.startsWith(`${other.feature}.`) &&
      other.effects.includes(effect),
  );
}
