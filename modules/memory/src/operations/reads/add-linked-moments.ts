import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import type { MemoryScope, RecalledItem } from '../../types.ts';
import { linkedMomentsOutput } from '../recalled-item-output.ts';
import type { MemoryParts } from '../types.ts';

// Each item with the moments that link to it, for an action that may read them. An item that no
// moment links to stays as it is.
export async function addLinkedMoments(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'readMomentsOf'>,
  action: ActionOrigin,
  items: readonly RecalledItem[],
): Promise<RecalledItem[]> {
  const linking = await parts.readMomentsOf?.(
    tx.wired,
    action,
    items.map((item) => ({ type: MEMORY_ITEM_TYPE, id: item.itemID })),
  );

  return items.map((item) => {
    const linked = linking?.get(item.itemID);

    return linked === undefined
      ? item
      : { ...item, linkedMoments: linkedMomentsOutput.parse(linked) };
  });
}
