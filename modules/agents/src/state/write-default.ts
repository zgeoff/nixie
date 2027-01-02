import { AGENT_SUBJECT_TYPE, DEFAULT_CHOSEN_KIND } from '../constants.ts';
import { readAgent } from './read-agent.ts';
import type { AgentReadParts } from './read-agents.ts';
import type { AgentsWriteTx } from './types.ts';

export async function writeDefault(
  tx: AgentsWriteTx,
  parts: AgentReadParts,
  agentID: string,
): Promise<boolean> {
  const selected = await readAgent(tx, parts, { kind: 'agent', agentID });

  if (selected?.read.kind !== 'active') {
    return false;
  }

  await tx.append({
    kind: DEFAULT_CHOSEN_KIND,
    subject: { type: AGENT_SUBJECT_TYPE, id: agentID },
    clear: {},
  });

  return true;
}
