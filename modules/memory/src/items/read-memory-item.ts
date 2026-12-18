import type { ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { MemoryScope } from '../types.ts';
import type { MemoryItems } from './build-memory-items.ts';
import { readMemoryItems } from './read-memory-items.ts';
import type { ItemLookup } from './read-memory-items.ts';

export async function readMemoryItem(
  tx: ReadTx<MemoryScope>,
  items: MemoryItems,
  itemID: string,
): Promise<ItemLookup> {
  const [lookup] = await readMemoryItems(tx, items, [itemID]);

  invariant(lookup !== undefined, 'a batch holds one lookup for each item it was given');

  return lookup;
}
