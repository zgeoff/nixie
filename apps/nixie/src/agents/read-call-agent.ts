import { AGENT_SUBJECT_TYPE } from '@heynixie/agents';
import type { CallsOptions } from '@heynixie/calls';
import invariant from 'tiny-invariant';
import type { buildNixieAgents } from './build-nixie-agents.ts';
import { readAgentsInstalled } from './read-agents-installed.ts';

type ReadCallAgent = NonNullable<CallsOptions['readAgentSubject']>;

export async function readCallAgent(
  registry: ReturnType<typeof buildNixieAgents>,
  wired: Parameters<ReadCallAgent>[0],
  call: Parameters<ReadCallAgent>[1],
): ReturnType<ReadCallAgent> {
  if (!readAgentsInstalled(wired)) {
    return null;
  }

  if (call.startedBy === 'you') {
    const agentID = await registry.readDefault(wired);

    invariant(agentID !== null, 'The installed agents have no default for this call.');

    return { type: AGENT_SUBJECT_TYPE, id: agentID };
  }

  const agent = await registry.readByActor(wired, call.action.actor.id);

  invariant(agent.kind !== 'missing', 'The actor that rang has no agent for this call.');

  return { type: AGENT_SUBJECT_TYPE, id: agent.identity.agentID };
}
