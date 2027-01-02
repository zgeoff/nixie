import type { AgentLookup, Reach } from '../reach/types.ts';

export interface TestAgents {
  // actors that reach everything, as the user does
  readonly userIDs: readonly string[];

  readonly agentIDs: readonly string[];
}

export function buildAgentLookup(agents: TestAgents): AgentLookup {
  const agentIDs = new Set(agents.agentIDs);

  const reach = (actorID: string): Reach | null => {
    if (agents.userIDs.includes(actorID)) {
      return { kind: 'every' };
    }

    return agentIDs.has(actorID) ? { kind: 'agent', agentID: actorID } : null;
  };

  return {
    readReach: (_wired, actor) => Promise.resolve(reach(actor.id)),
    readAgentID: (_wired, maker) => {
      const id = agentIDs.has(maker) ? maker : null;

      return Promise.resolve(id);
    },
  };
}
