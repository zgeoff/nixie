import { toBroughtReach } from '@heynixie/kernel';
import type { UseLimit } from '@heynixie/kernel';
import type { TaskTool } from '../types.ts';
import { pickServerUses } from '../work/choice/pick-server-uses.ts';

export interface ToolReach {
  readonly operations: readonly string[];

  // The only servers' tools among them. The operations hold one name for all that a server's feature
  // brings.
  readonly onlyUses: readonly UseLimit[];
}

// What the named tools come to, with the operations that each covers, or null when a name is no tool
// offered.
export function pickToolReach(
  names: readonly string[],
  offered: readonly TaskTool[],
): ToolReach | null {
  const named = names.map((name) => offered.filter((tool) => tool.name === name));

  if (named.some((tools) => tools.length === 0)) {
    return null;
  }

  const tools = named.flat();

  const onlyUses = pickServerUses(
    tools.map((tool) => tool.operation),
    tools,
  );

  return {
    operations: [
      ...new Set([
        ...tools.filter((tool) => tool.broughtBy === null).map((tool) => tool.operation),
        ...tools.flatMap((tool) => tool.covers ?? []),
        ...onlyUses.map((limit) => toBroughtReach(limit.type)),
      ]),
    ],
    onlyUses,
  };
}
