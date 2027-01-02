import invariant from 'tiny-invariant';
import type { startTestNixie } from '../start/test-utils/start-test-nixie.ts';

type Started = Extract<Awaited<ReturnType<typeof startTestNixie>>, { readonly kind: 'started' }>;

// The ID that a rule names an agent by: the installed assistant's, or that of the agent with this name.
export async function readAgentID(
  nixie: Pick<Started['nixie'], 'you'>,
  name?: string,
): Promise<string> {
  const listed = await nixie.you.act('agents.list', {});

  invariant(listed.kind === 'done', `the agents read ended ${listed.kind}`);

  const found = listed.value.agents.find((agent) =>
    name === undefined ? agent.agentID === listed.value.defaultAgentID : agent.name === name,
  );

  invariant(found !== undefined, 'the agent is registered');

  return found.agentID;
}
