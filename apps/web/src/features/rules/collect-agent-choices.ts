import type { ThreadAgent } from '../../system/modules/types.ts';
import type { AgentChoice } from './rule-form/types.ts';

// Each agent that a rule can be written for, which is each active one.
export function collectAgentChoices(agents: readonly ThreadAgent[]): readonly AgentChoice[] {
  return agents
    .filter((agent) => agent.state === 'active')
    .map((agent) => ({
      id: agent.shortID ?? agent.agentID,
      agentID: agent.agentID,
      name: agent.name ?? `agent ${agent.shortID ?? agent.agentID}`,
    }));
}
