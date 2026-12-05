import { featureToolGroups } from './feature-tool-groups';
import { findServerOfTool } from './find-server-of-tool';
import { findToolGroup } from './find-tool-group';
import { pickServerDescription } from './pick-server-description';
import { toolGroups } from './tool-groups';
import type { ToolGroup, ToolGroupContext, ToolGroupLine } from './types';

// One line for each group that holds a tool in the list, in the order the prompt shows them. A
// group with no tool in the list is a feature that is off.
export function collectToolGroupLines(
  names: readonly string[],
  serverIDs: readonly string[],
  context: ToolGroupContext,
): readonly ToolGroupLine[] {
  // Separate counts, because an MCP server may take the ID of a built-in group, such as `google`.
  const serverCounts = new Map<string, number>();
  const groupIDs = new Set<string>();

  for (const name of names) {
    const serverID = findServerOfTool(name, serverIDs);

    if (serverID === null) {
      const group = findToolGroup(name);

      if (group !== null) {
        groupIDs.add(group.id);
      }
    } else {
      serverCounts.set(serverID, (serverCounts.get(serverID) ?? 0) + 1);
    }
  }

  const collectFixed = (groups: readonly ToolGroup[]) =>
    groups.flatMap((group) =>
      groupIDs.has(group.id) ? [{ id: group.id, text: group.buildText(context.ownerName) }] : [],
    );

  const servers = serverIDs.flatMap((serverID) => {
    const count = serverCounts.get(serverID);

    return count === undefined
      ? []
      : [
          {
            id: serverID,
            text: pickServerDescription(context, serverID) ?? `${String(count)} tools`,
          },
        ];
  });

  return [
    ...collectFixed(toolGroups.leading),
    ...collectFixed(featureToolGroups.list()),
    ...servers,
    ...collectFixed(toolGroups.trailing),
  ];
}
