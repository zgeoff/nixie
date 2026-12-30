import type { ReadTx } from '@heynixie/kernel';
import type { Reach } from '@heynixie/versions';
import invariant from 'tiny-invariant';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';
import { readMemoryItems } from './read-memory-items.ts';
import type { ItemLookup } from './read-memory-items.ts';

export async function readMemoryItem(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items' | 'agents' | 'readAgentName'>,
  itemID: string,
  reach: Reach,
): Promise<ItemLookup> {
  const [lookup] = await readMemoryItems(tx, parts, [itemID], reach);

  invariant(lookup !== undefined, 'a batch holds one lookup for each item it was given');

  return lookup;
}
