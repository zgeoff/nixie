import type { ToolGroup } from './types';

const groups: { held: readonly ToolGroup[] } = { held: [] };

// The groups of the features that are on, which the server sets at its start. The prompt lists
// each after the built-in groups, and a tool of one finds its hint in it.
export const featureToolGroups = {
  set: (next: readonly ToolGroup[]): void => {
    groups.held = next;
  },
  list: (): readonly ToolGroup[] => groups.held,
};
