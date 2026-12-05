import { featureToolGroups } from './feature-tool-groups';
import { toolGroups } from './tool-groups';
import type { ToolGroup } from './types';

// The group that claims the tool, or null for a tool that sits in no group.
export function findToolGroup(name: string): ToolGroup | null {
  return (
    [...toolGroups.claimOrder, ...featureToolGroups.list()].find((group) =>
      isInGroup(group, name),
    ) ?? null
  );
}

function isInGroup(group: ToolGroup, name: string): boolean {
  return group.names.some((entry) =>
    entry.endsWith('.') ? name.startsWith(entry) : name === entry,
  );
}
