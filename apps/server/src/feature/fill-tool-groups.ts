import { callToolGroup } from '@heynixie/calls';
import type { ToolGroup } from '@heynixie/tools/groups';
import { featureToolGroups } from '@heynixie/tools/groups';

interface ToolGroupsConfig {
  readonly voice?: unknown;
}

// Fills the tool groups that the features add to the prompt, and leaves out those of a feature that
// is off. It runs before any part starts, because the first turn reads the groups.
export function fillToolGroups(config: ToolGroupsConfig, groups: readonly ToolGroup[]): void {
  featureToolGroups.set([...(config.voice === undefined ? [] : [callToolGroup]), ...groups]);
}
