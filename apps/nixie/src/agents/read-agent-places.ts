import type { WiredRead } from '@heynixie/kernel';
import type { buildNixieAgents } from './build-nixie-agents.ts';
import { readAgentsInstalled } from './read-agents-installed.ts';

export async function readAgentPlaces(
  wired: WiredRead,
  actorID: string,
  agents: Pick<ReturnType<typeof buildNixieAgents>, 'readByActor'>,
) {
  if (!readAgentsInstalled(wired)) {
    return null;
  }

  const agent = await agents.readByActor(wired, actorID);

  return agent.kind === 'active' ? agent.profile.places : null;
}
