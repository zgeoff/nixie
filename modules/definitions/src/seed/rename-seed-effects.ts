import type { EffectOverride } from '@heynixie/policy/rules';
import { findRenamedToolName } from '@heynixie/tools/names';

// Moves each override of a stored seed record that names a tool by the name of an earlier release to
// the tool's current name. An override already under the current name wins over one under the old
// name.
export function renameSeedEffects(
  overrides: ReadonlyMap<string, EffectOverride>,
): ReadonlyMap<string, EffectOverride> {
  const effects = new Map<string, EffectOverride>();

  for (const [tool, override] of overrides) {
    const to = findRenamedToolName(tool);

    if (to === null) {
      effects.set(tool, override);
    } else if (!overrides.has(to)) {
      effects.set(to, override);
    }
  }

  return effects;
}
