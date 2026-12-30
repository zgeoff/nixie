import { renderPlainValue } from '../mandate/render-plain-value.ts';
import type { Callers } from '../types.ts';
import { UNKNOWN_ACTOR_PREFIX } from './constants.ts';
import type { UnknownCallers } from './to-stored-rule.ts';

export interface CallerRefusal {
  readonly code: 'unknown_caller';
  readonly message: string;
  readonly unknownIDs: string[];

  // the agents it could be
  readonly agents: { agentID: string; name: string }[];
}

// Why a rule can't name these callers, with what it can name, or null when each is known.
export function pickCallerRefusal(unknown: UnknownCallers, callers: Callers): CallerRefusal | null {
  if (unknown.agents.length === 0 && unknown.system.length === 0) {
    return null;
  }

  const agents = callers.agents
    .filter((agent) => agent.state === 'active')
    .map((agent) => ({ agentID: agent.id, name: agent.name }));

  const listed = agents.map((agent) => `${renderPlainValue(agent.name)} (${agent.agentID})`);

  const sentences = [
    ...(unknown.agents.length === 0
      ? []
      : [
          `No agent has the ID ${unknown.agents.map((id) => renderPlainValue(id)).join(' or ')}.`,
          listed.length === 0 ? 'You have no agents.' : `Your agents: ${listed.join(', ')}.`,
        ]),
    ...unknown.system.map((name) =>
      name.startsWith(UNKNOWN_ACTOR_PREFIX)
        ? `${renderPlainValue(name)} matches no action. Take it out of system.`
        : `No caller is named ${renderPlainValue(name)}. system takes ${callers.system.map((one) => one.name).join(', ')}.`,
    ),
  ];

  return {
    code: 'unknown_caller',
    message: sentences.join(' '),
    unknownIDs: [...unknown.agents, ...unknown.system],
    agents,
  };
}
