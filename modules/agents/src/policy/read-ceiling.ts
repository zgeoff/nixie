import type { AgentsReadTx } from '../state/types.ts';
import type { AgentsOptions } from '../types.ts';

// The actor whose ask and deny rules also bind the named one: the installed assistant, for an agent
// that the registry added, and null for every other actor. An agent that can't act keeps it, because
// the guard over the policy refuses whatever that agent asks for.
export async function readCeiling(
  tx: AgentsReadTx,
  originalActor: AgentsOptions['originalActor'],
  actorID: string,
): Promise<string | null> {
  const added = await tx.db
    .selectFrom('agents_identities')
    .select('agent_id')
    .where('actor_id', '=', actorID)
    .where('is_original', '=', 0)
    .executeTakeFirst();

  return added === undefined ? null : originalActor.id;
}
