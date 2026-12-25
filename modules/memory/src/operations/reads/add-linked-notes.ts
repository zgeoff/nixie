import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import type { MemoryScope, RecalledItem } from '../../types.ts';
import { linkedNotesOutput } from '../recalled-item-output.ts';
import type { MemoryParts } from '../types.ts';

// Each item with the notes that link to it, for an action that may read them. An item that no note
// links to stays as it is.
export async function addLinkedNotes(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'readLinksTo'>,
  action: ActionOrigin,
  items: readonly RecalledItem[],
): Promise<RecalledItem[]> {
  const linking = await parts.readLinksTo?.(
    tx.wired,
    action,
    items.map((item) => ({ type: MEMORY_ITEM_TYPE, id: item.itemID })),
  );

  return items.map((item) => {
    const linked = linking?.get(item.itemID);

    return linked === undefined ? item : { ...item, linkedNotes: linkedNotesOutput.parse(linked) };
  });
}
