import type { DescriptionField, ReadTx } from '@heynixie/kernel';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import type { MemoryScope } from '../../types.ts';
import type { MemoryParts } from '../types.ts';

const UNSEEN_ITEM = 'This item is gone, or its words cannot be read.';

// The line of a card that shows which fact it is about.
export async function readItemField(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  itemID: string,
): Promise<DescriptionField> {
  // Only the user reads a card.
  const lookup = await readMemoryItem(tx, parts, itemID, { kind: 'every' });

  return {
    label: 'Memory',
    value: lookup.kind === 'found' ? lookup.item.body.text : UNSEEN_ITEM,
  };
}
