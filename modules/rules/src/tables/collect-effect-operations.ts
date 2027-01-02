import type { WiredRead } from '@heynixie/kernel';

type Installed = ReturnType<WiredRead['readInstalled']>;

// The picker and the checks on a rule must agree on the names a rule can match.
export function collectEffectOperations(
  installed: Installed,
): ReadonlyMap<string, ReadonlySet<string>> {
  const grouped = new Map<string, Set<string>>();

  // Background work, such as a poll, can have an effect without an operation.
  for (const effect of installed.works) {
    grouped.set(effect, new Set());
  }

  for (const listed of installed.operations) {
    const effects = listed.effects.length === 0 ? [listed.operation] : listed.effects;

    for (const effect of effects) {
      const names = grouped.get(effect) ?? new Set<string>();

      names.add(listed.operation);
      grouped.set(effect, names);
    }
  }

  return grouped;
}
