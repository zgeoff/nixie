import type { ReadTx } from '@heynixie/kernel';
import { readHeldItems } from '@heynixie/versions';
import type { HeldItem, Reach, Whose } from '@heynixie/versions';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';

export interface MemoryReach {
  readonly reach: Reach;
  readonly whose?: Whose | undefined;

  // Every item when none is given.
  readonly itemIDs?: readonly string[];
}

// The items within the caller's reach, forgotten ones too, by item ID.
export async function readHeldMemory(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items' | 'agents'>,
  query: MemoryReach,
): Promise<ReadonlyMap<string, HeldItem>> {
  const owners = await parts.items.readOwners(tx, query.itemIDs);

  return readHeldItems(tx.wired, owners, {
    agents: parts.agents,
    reach: query.reach,
    whose: query.whose,
  });
}
