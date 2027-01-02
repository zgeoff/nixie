import { useWebModules } from '../../system/modules/use-web-modules.ts';

interface AgentNames {
  readonly names: ReadonlyMap<string, string>;

  // whether the agents are here, so one with no entry is truly gone
  readonly isLoaded: boolean;
}

// The name of each agent by its ID, from whichever module knows the agents.
export function useAgentNames(): AgentNames {
  const names = new Map<string, string>();

  let isLoaded = false;

  // The installed modules stay in the same order while the app runs.
  for (const module of useWebModules()) {
    const agents = module.useThreadAgents?.().agents;

    isLoaded ||= agents !== undefined;

    for (const agent of agents ?? []) {
      names.set(agent.agentID, agent.name ?? 'an agent with no name');
    }
  }

  return { names, isLoaded };
}
