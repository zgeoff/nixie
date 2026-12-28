import type { AgentRead } from '@heynixie/agents';
import type { WiredRead } from '@heynixie/kernel';

export interface AgentIDNeeds {
  readonly assistantID: string;
  readonly readByActor: (wired: WiredRead, actorID: string) => Promise<AgentRead>;
}

// The ID of the assistant's own agent, or null while the registry holds no active one. Kept once
// found, because that agent is never retired or renumbered. Read it first outside any action, or
// the action lists the registry among what it drew on.
export function makeReadAgentID(needs: AgentIDNeeds): (wired: WiredRead) => Promise<string | null> {
  const held: { agentID: string | null } = { agentID: null };

  return async (wired) => {
    if (held.agentID === null) {
      const agent = await needs.readByActor(wired, needs.assistantID);

      held.agentID = agent.kind === 'active' ? agent.identity.agentID : null;
    }

    return held.agentID;
  };
}
