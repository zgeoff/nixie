import { useWebModules } from '../modules/use-web-modules.ts';
import { collectItemOwners } from './collect-item-owners.ts';
import type { ItemOwners } from './types.ts';

// Whose items the pages can tell apart. An app with no agents, or a list that did not load, leaves
// the pages as with one agent.
export function useItemOwners(): ItemOwners {
  const agents = [];

  // The installed modules stay in the same order while the app runs.
  for (const module of useWebModules()) {
    if (module.useThreadAgents !== undefined) {
      agents.push(...(module.useThreadAgents().agents ?? []));
    }
  }

  return collectItemOwners(agents);
}
