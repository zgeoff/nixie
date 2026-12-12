import type { ToolDeclaration } from '@heynixie/wire/loop';

// The tool list of a compaction's opening: each tool the superseded transcript could call holds no
// deferred flag, so the model never searches for a tool twice. The list keeps its order, and the
// tools hash leaves the flag out, so the new opening keeps the hash.
export function pickOpeningTools(
  tools: readonly ToolDeclaration[],
  callable: readonly string[],
): ToolDeclaration[] {
  return tools.map((tool) => {
    if (tool.isDeferred !== true || !callable.includes(tool.name)) {
      return tool;
    }

    const { isDeferred: _, ...declared } = tool;

    return declared;
  });
}
