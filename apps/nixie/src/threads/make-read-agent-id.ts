import type { AgentRead } from '@heynixie/agents';
import type { WiredRead } from '@heynixie/kernel';

export interface AgentIDNeeds {
  readonly assistantID: string;
  readonly readByActor: (wired: WiredRead, actorID: string) => Promise<AgentRead>;
}

// The ID of the agent that the assistant is, or null while the registry holds no active one for it.
export function makeReadAgentID(needs: AgentIDNeeds): (wired: WiredRead) => Promise<string | null> {
  return async (wired) => {
    const agent = await needs.readByActor(wired, needs.assistantID);

    return agent.kind === 'active' ? agent.identity.agentID : null;
  };
}
