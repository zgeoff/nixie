import type { AgentLookup, Reach } from '../reach/types.ts';

export interface TestAgents {
  // actors that reach everything, as the user does
  readonly userIDs: readonly string[];

  // the actor of the original agent, which also holds what no agent made
  readonly originalID: string;

  // the actors of the other agents
  readonly otherIDs?: readonly string[];
}

// Who each caller is, for a test. An agent's ID is its actor's ID.
export function buildAgentLookup(agents: TestAgents): AgentLookup {
  const others = agents.otherIDs ?? [];

  return {
    readReach: (_wired, actor) => {
      const reach = toReach(agents, actor.id);

      return Promise.resolve(reach);
    },
    readAgentID: (_wired, makerActorID) => {
      const agentID = others.includes(makerActorID) ? makerActorID : agents.originalID;

      return Promise.resolve(agentID);
    },
  };
}

function toReach(agents: TestAgents, actorID: string): Reach | null {
  const others = agents.otherIDs ?? [];

  if (agents.userIDs.includes(actorID)) {
    return { kind: 'every' };
  }

  if (actorID === agents.originalID) {
    return { kind: 'agent', agentID: actorID, makers: { except: others } };
  }

  return others.includes(actorID)
    ? { kind: 'agent', agentID: actorID, makers: { only: actorID } }
    : null;
}
