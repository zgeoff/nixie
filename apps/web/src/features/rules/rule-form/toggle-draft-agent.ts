import { isRecord } from '@zgeoff/std';
import type { AgentChoice, RuleDraft } from './types.ts';

// Whether the rule in the form is for the agent. A draft made before the agents loaded holds each of
// them in everything else.
export function isDraftAgent(draft: RuleDraft, agent: AgentChoice): boolean {
  const listed = parseRestAgents(draft.rest)?.agents ?? [];

  return [...draft.agents, ...listed].some((id) => isAgentID(agent, id));
}

// The draft with the agent's box ticked or not. It takes the agent out of everything else, so its box
// alone says whether the rule is for it.
export function toggleDraftAgent(
  draft: RuleDraft,
  agent: AgentChoice,
  isTicked: boolean,
): RuleDraft {
  const others = draft.agents.filter((id) => !isAgentID(agent, id));

  return {
    ...draft,
    agents: isTicked ? [...others, agent.id] : others,
    rest: removeRestAgent(draft.rest, agent),
  };
}

function isAgentID(agent: AgentChoice, id: unknown): boolean {
  return id === agent.id || id === agent.agentID;
}

function removeRestAgent(text: string, agent: AgentChoice): string {
  const rest = parseRestAgents(text);

  if (rest === null || !rest.agents.some((id) => isAgentID(agent, id))) {
    return text;
  }

  const { agents: _agents, ...fields } = rest.fields;
  const agents = rest.agents.filter((id) => !isAgentID(agent, id));
  const next = agents.length === 0 ? fields : { ...fields, agents };

  return Object.keys(next).length === 0 ? '' : JSON.stringify(next, null, 2);
}

interface Rest {
  readonly fields: Readonly<Record<string, unknown>>;
  readonly agents: readonly unknown[];
}

// Everything else and its agents, or null when it holds no list of agents that reads.
function parseRestAgents(text: string): Rest | null {
  try {
    const fields: unknown = JSON.parse(text);

    return isRecord(fields) && Array.isArray(fields['agents'])
      ? { fields, agents: fields['agents'] }
      : null;
  } catch {
    return null;
  }
}
