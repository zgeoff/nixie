import type { ActionOrigin, ReadTx, SubjectRef } from '@heynixie/kernel';
import { readMemoryItem } from '../items/read-memory-item.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';

// The whole text of an item for the owner alone, or null when it is gone or can't be read. It never
// counts as the item coming up.
export async function readItemText(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'isOwner' | 'items' | 'agents' | 'readAgentName'>,
  action: Pick<ActionOrigin, 'actor'>,
  item: SubjectRef,
): Promise<string | null> {
  if (!parts.isOwner(action.actor)) {
    return null;
  }

  const lookup = await readMemoryItem(tx, parts, item.id, { kind: 'every' });

  return lookup.kind === 'found' ? lookup.item.body.text : null;
}
