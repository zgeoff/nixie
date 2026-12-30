import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import type { MemoryScope, RecalledItem } from '../../types.ts';
import { linkCountsOutput } from '../recalled-item-output.ts';
import type { MemoryParts } from '../types.ts';

// Each item with how many notes dispute or replace it. An item that none does stays as it is.
export async function addLinkCounts(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'countLinksTo'>,
  action: ActionOrigin,
  items: readonly RecalledItem[],
): Promise<RecalledItem[]> {
  const counts = await parts.countLinksTo?.(
    tx.wired,
    action,
    items.map((item) => ({ type: MEMORY_ITEM_TYPE, id: item.itemID })),
  );

  return items.map((item) => {
    const counted = counts?.get(item.itemID);

    return counted === undefined ? item : { ...item, linkCounts: linkCountsOutput.parse(counted) };
  });
}
