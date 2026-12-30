import type { Actor, ReadTx, SubjectRef } from '@heynixie/kernel';
import { MEMORY_ITEM_TYPE } from '../constants.ts';
import { readHeldMemory } from '../items/read-held-memory.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';

// Whether an item is out of this actor's reach, for a feature that would link to it or cite it. An
// item that nixie never had counts as out of reach too. Another feature's record never does.
export async function readIsItemHidden(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items' | 'agents'>,
  actor: Pick<Actor, 'id'>,
  item: SubjectRef,
): Promise<boolean> {
  if (item.type !== MEMORY_ITEM_TYPE) {
    return false;
  }

  const reach = await parts.agents.readReach(tx.wired, actor);

  if (reach === null) {
    return true;
  }

  const held = await readHeldMemory(tx, parts, { reach, itemIDs: [item.id] });

  return !held.has(item.id);
}
