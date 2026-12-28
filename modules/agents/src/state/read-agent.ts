import { readAgents } from './read-agents.ts';
import type { AgentReadParts, AgentSelection, StoredAgent } from './read-agents.ts';
import type { AgentsReadTx } from './types.ts';

// The one agent of an ID or of an actor, or null when the registry has none.
export async function readAgent(
  tx: AgentsReadTx,
  parts: AgentReadParts,
  selection: Exclude<AgentSelection, { readonly kind: 'all' | 'lifetimes' }>,
): Promise<StoredAgent | null> {
  const [stored] = await readAgents(tx, parts, selection);

  return stored ?? null;
}
