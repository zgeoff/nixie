import { collectToolGroupLines, isToolDeferred } from '@heynixie/tools/groups';
import type { ToolGroupContext, ToolGroupLine } from '@heynixie/tools/groups';
import { collectHeldToolNames } from '@heynixie/tools/names';

export interface ToolGroupReads {
  // the names the conversation lists, with `<server>.*` for each MCP server
  readonly listed: readonly string[];

  readonly registry: {
    readonly toolNames: readonly string[];
    readonly serverIDs: readonly string[];
    readonly isOwnTool: (name: string) => boolean;
  };
  readonly readHeldBackTools: () => Promise<readonly string[]>;
  readonly context: ToolGroupContext;
}

// Reads one line for each group that holds a tool the conversation loads with a search, which
// leaves out the tools that no step lists for now.
export async function readToolGroups(reads: ToolGroupReads): Promise<readonly ToolGroupLine[]> {
  const heldBackNames = await reads.readHeldBackTools();

  const heldBack = new Set(heldBackNames);

  const held = collectHeldToolNames(
    reads.listed,
    reads.registry.toolNames,
    reads.registry.serverIDs,
  ).held.filter((name) => !heldBack.has(name) && isToolDeferred(name, reads.registry));

  return collectToolGroupLines(held, reads.registry.serverIDs, reads.context);
}
