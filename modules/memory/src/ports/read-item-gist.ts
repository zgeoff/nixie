import type { ActionOrigin, ReadTx, SubjectRef } from '@heynixie/kernel';
import { MEMORY_ITEM_TYPE } from '../constants.ts';
import { readMemoryItem } from '../items/read-memory-item.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';

// The gist of an item, for a feature that names it, or null when the item is gone or can't be read, or
// the action may not recall it. The action is null for a card, which only the owner reads.
export async function readItemGist(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items'>,
  action: Pick<ActionOrigin, 'mayUse'> | null,
  item: SubjectRef,
): Promise<string | null> {
  const mayRead = action === null || action.mayUse('memory.recall', [item]);

  if (item.type !== MEMORY_ITEM_TYPE || !mayRead) {
    return null;
  }

  const lookup = await readMemoryItem(tx, parts.items, item.id);

  return lookup.kind === 'found' ? lookup.item.body.gist : null;
}
