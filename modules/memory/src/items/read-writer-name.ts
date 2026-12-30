import type { ReadTx } from '@heynixie/kernel';
import type { Reach, Versioned } from '@heynixie/versions';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';
import type { StoredBody } from './build-memory-items.ts';

// The name of the agent that wrote an item's words, or null when the reader did. The user reads whose
// an item is from its agent, so only an agent is told.
export async function readWriterName(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items' | 'agents' | 'readAgentName'>,
  item: Versioned<StoredBody>,
  reach: Reach,
): Promise<string | null> {
  if (reach.kind !== 'agent') {
    return null;
  }

  const actorID = await readWordsActorID(tx, parts, item);
  const agentID = await parts.agents.readAgentID(tx.wired, actorID);

  if (agentID === reach.agentID) {
    return null;
  }

  const name = await parts.readAgentName(tx.wired, agentID);

  return name ?? 'another agent';
}

// The actor behind the first version that held these words. A change of the end time or the labels
// keeps them, and an undo can bring them back.
async function readWordsActorID(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items'>,
  item: Versioned<StoredBody>,
): Promise<string> {
  if (item.version === item.firstVersion) {
    return item.actorID;
  }

  const heads = await parts.items.history(tx, item.item);

  for (const head of heads) {
    const read = head.isForgotten ? null : await parts.items.read(tx, item.item, head.version);

    if (read?.kind === 'found' && read.item.body.text === item.body.text) {
      return head.actorID;
    }
  }

  return item.actorID;
}
