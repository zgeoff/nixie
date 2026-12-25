import type { ActionOrigin, ReadTx, SubjectRef } from '@heynixie/kernel';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import type { MemoryScope } from '../../types.ts';
import type { MemoryParts } from '../types.ts';

// An item's text for another feature's page, or null unless the user asks. A retired item has words
// too. It counts as no recall.
export async function describeItem(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items' | 'isOwner'>,
  action: ActionOrigin,
  item: SubjectRef,
): Promise<string | null> {
  if (item.type !== MEMORY_ITEM_TYPE || !parts.isOwner(action.actor)) {
    return null;
  }

  const lookup = await readMemoryItem(tx, parts.items, item.id);

  return lookup.kind === 'found' ? lookup.item.body.text : null;
}
