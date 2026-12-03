import type { EffectOverride } from '@heynixie/policy/rules';
import { findRenamedToolName } from '@heynixie/tools/names';
import type { ToolRenameWarning } from '../types';

export interface RenamedEffects {
  readonly effects: ReadonlyMap<string, EffectOverride>;
  readonly warnings: readonly ToolRenameWarning[];
}

// Moves each override that names a tool by the name of an earlier release to the tool's current
// name, so the seed does not refuse it as an unknown tool. An override already under the current name
// wins over one under the old name.
export function renameEffectTools(
  overrides: ReadonlyMap<string, EffectOverride>,
  paths: ReadonlyMap<string, string>,
): RenamedEffects {
  const warnings: ToolRenameWarning[] = [];

  const effects = new Map<string, EffectOverride>();

  for (const [tool, override] of overrides) {
    const to = findRenamedToolName(tool);

    if (to === null) {
      effects.set(tool, override);
      continue;
    }

    warnings.push({ kind: 'tool_renamed', path: paths.get(tool) ?? 'effects/', from: tool, to });

    if (!overrides.has(to)) {
      effects.set(to, override);
    }
  }

  return { effects, warnings };
}
