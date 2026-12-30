import type { ReadTx } from '@heynixie/kernel';
import type { Reach } from '@heynixie/versions';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';

export interface WordsWriter {
  readonly reach: Reach;
  readonly isByOwner: boolean;

  // null for an imported item that didn't bring the version of its words
  readonly actorID: string | null;
}

// The name of the agent that wrote the words, or null when the user or the reader did. The user
// reads whose an item is from its agent, so only an agent is told.
export async function readWriterName(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'agents' | 'readAgentName'>,
  writer: WordsWriter,
): Promise<string | null> {
  if (writer.isByOwner || writer.actorID === null || writer.reach.kind !== 'agent') {
    return null;
  }

  const agentID = await parts.agents.readAgentID(tx.wired, writer.actorID);

  if (agentID === writer.reach.agentID) {
    return null;
  }

  const name = await parts.readAgentName(tx.wired, agentID);

  return name ?? 'another agent';
}
