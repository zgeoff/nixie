import type { AgentsParts } from '../operations/types.ts';
import { readAgents } from '../state/read-agents.ts';
import type { AgentsReadTx } from '../state/types.ts';
import { pickNameRefusal } from './pick-name-refusal.ts';

// selfAgentID is the agent being renamed, or null for a new one.
export async function readNameRefusal(
  tx: AgentsReadTx,
  parts: AgentsParts,
  name: string,
  selfAgentID: string | null,
): Promise<{ readonly kind: 'name-taken' } | null> {
  const agents = await readAgents(tx, parts, { kind: 'all' });

  const others = agents.flatMap((agent) =>
    agent.read.kind === 'active' && agent.row.agent_id !== selfAgentID
      ? [agent.read.profile.name]
      : [],
  );

  // The original agent may take back the label of its own actor.
  const isOriginal = agents.some(
    (agent) => agent.row.agent_id === selfAgentID && agent.row.is_original === 1,
  );

  const installed = parts.options.installedActors
    .filter((actor) => !(isOriginal && actor.id === parts.options.originalActor.id))
    .map((actor) => actor.label);

  return pickNameRefusal({ name, taken: [...others, ...installed] });
}
