import { useWebModules } from '../../system/modules/use-web-modules.ts';

// The name of each agent by its ID, from whichever module knows the agents.
export function useAgentNames(): ReadonlyMap<string, string> {
  const names = new Map<string, string>();

  // The installed modules stay in the same order while the app runs.
  for (const module of useWebModules()) {
    if (module.useThreadAgents === undefined) {
      continue;
    }

    for (const agent of module.useThreadAgents().agents ?? []) {
      if (agent.name !== null) {
        names.set(agent.agentID, agent.name);
      }
    }
  }

  return names;
}
