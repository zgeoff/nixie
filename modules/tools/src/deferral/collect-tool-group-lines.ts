import { findServerOfTool } from './find-server-of-tool';
import { findToolGroup } from './find-tool-group';
import { toolGroups } from './tool-groups';
import type { ToolGroup, ToolGroupContext, ToolGroupLine } from './types';

// One line for each group that holds a tool in the list, in the order the prompt shows them. A
// group with no tool in the list is a feature that is off.
export function collectToolGroupLines(
  names: readonly string[],
  serverIDs: readonly string[],
  context: ToolGroupContext,
): readonly ToolGroupLine[] {
  const counts = new Map<string, number>();

  for (const name of names) {
    const id = findServerOfTool(name, serverIDs) ?? findToolGroup(name)?.id ?? null;

    if (id !== null) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }

  const collectFixed = (groups: readonly ToolGroup[]) =>
    groups.flatMap((group) =>
      counts.has(group.id) ? [{ id: group.id, text: group.buildText(context.ownerName) }] : [],
    );

  const servers = serverIDs.flatMap((serverID) => {
    const count = counts.get(serverID);

    return count === undefined
      ? []
      : [{ id: serverID, text: context.serverDescriptions[serverID] ?? `${String(count)} tools` }];
  });

  return [...collectFixed(toolGroups.leading), ...servers, ...collectFixed(toolGroups.trailing)];
}
