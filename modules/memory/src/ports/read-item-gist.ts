import type { ActionOrigin, ReadTx, SubjectRef } from '@heynixie/kernel';
import { MEMORY_ITEM_TYPE } from '../constants.ts';
import { readMemoryItem } from '../items/read-memory-item.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';
import { formatAboutWords } from '../utils/format-about-words.ts';

// The gist of an item, for a feature that names it, or null when the item is gone, out of reach or
// can't be read, or the action may not recall it. The action is null for a card, which only the owner
// reads.
export async function readItemGist(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items' | 'agents' | 'readAgentName'>,
  action: Pick<ActionOrigin, 'actor' | 'mayUse'> | null,
  item: SubjectRef,
): Promise<string | null> {
  const mayRead = action === null || action.mayUse('memory.recall', [item]);

  if (item.type !== MEMORY_ITEM_TYPE || !mayRead) {
    return null;
  }

  const reach =
    action === null
      ? ({ kind: 'every' } as const)
      : await parts.agents.readReach(tx.wired, action.actor);

  if (reach === null) {
    return null;
  }

  const lookup = await readMemoryItem(tx, parts, item.id, reach);

  return lookup.kind === 'found' ? formatAboutWords(lookup.item.body.gist, lookup.aboutName) : null;
}
