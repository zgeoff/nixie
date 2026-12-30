import type { Actor, WiredRead } from '@heynixie/kernel';
import type { AgentLookup, Reach } from './types.ts';

// The reach of the actor that asks. An actor with none reads and changes nothing, so its action
// fails.
export async function requireReach(
  wired: WiredRead,
  agents: AgentLookup,
  actor: Pick<Actor, 'id'>,
): Promise<Reach> {
  const reach = await agents.readReach(wired, actor);

  if (reach === null) {
    throw new Error('Only the user, the host and an agent can reach these items.');
  }

  return reach;
}
