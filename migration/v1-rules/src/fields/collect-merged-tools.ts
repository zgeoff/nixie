import { V1_TOOL_NAMES } from '../v1-tools/v1-tool-names.ts';
import type { FieldsReading } from './types.ts';

// The v1 tools whose work v2 does with the same operation as this one, and which the rule leaves
// out. A grant of the operation would allow them too.
export function collectMergedTools(
  tool: string,
  tools: readonly unknown[],
  reading: FieldsReading,
): readonly string[] {
  const old = reading.context.effects.has(tool) ? undefined : V1_TOOL_NAMES[tool];

  return old?.kind === 'renamed'
    ? (old.mergedWith ?? []).filter((name) => !tools.includes(name))
    : [];
}
