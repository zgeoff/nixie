import type { Actor, ReadTx } from '@heynixie/kernel';
import type { MemoryParts } from '../operations/types.ts';
import { isIndexEmpty } from '../topics/is-index-empty.ts';
import { readIndex } from '../topics/read-index.ts';
import { renderIndex } from '../topics/render-index.ts';
import type { MemoryScope } from '../types.ts';

// The words of the index that a transcript opens with for this actor, or null when it would hold
// nothing.
export async function readIndexText(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  actor: Pick<Actor, 'id'>,
  canRecall: boolean,
): Promise<string | null> {
  const reach = await parts.agents.readReach(tx.wired, actor);

  if (reach === null) {
    return null;
  }

  const index = await readIndex(tx, parts, reach);

  return isIndexEmpty(index) ? null : renderIndex(index, parts.ownerName, canRecall);
}
