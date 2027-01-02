import type { ReadTx } from '@heynixie/kernel';
import type { HeldItem } from '@heynixie/versions';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';

// The name of the agent that an item belongs to, or null when the item is the reader's own. Every item
// is the user's own.
export async function readOtherAgentName(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'readAgentName'>,
  held: HeldItem,
): Promise<string | null> {
  if (held.isOwn || held.agentID === null) {
    return null;
  }

  const name = await parts.readAgentName(tx.wired, held.agentID);

  return name ?? 'another agent';
}
