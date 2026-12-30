import type { ActionOrigin, ReadTx, SubjectRef } from '@heynixie/kernel';
import { MEMORY_ITEM_TYPE } from '../constants.ts';
import { readMemoryItem } from '../items/read-memory-item.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';

// Whether an item is retired, for a feature that names it. An item whose end time passed counts
// before the lapse worker gets to it. The answer is false when the item is gone or can't be read, or
// the action may not recall it.
export async function readIsItemRetired(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items' | 'agents' | 'readAgentName'>,
  action: Pick<ActionOrigin, 'actor' | 'mayUse'>,
  item: SubjectRef,
): Promise<boolean> {
  if (item.type !== MEMORY_ITEM_TYPE || !action.mayUse('memory.recall', [item])) {
    return false;
  }

  const reach = await parts.agents.readReach(tx.wired, action.actor);

  if (reach === null) {
    return false;
  }

  const lookup = await readMemoryItem(tx, parts, item.id, reach);

  if (lookup.kind !== 'found') {
    return false;
  }

  const untilMs = lookup.facts.until_ms;

  return lookup.item.state === 'retired' || (untilMs !== null && untilMs <= tx.nowMs);
}
