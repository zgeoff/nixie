import type { Actor, ReadTx, SubjectRef } from '@heynixie/kernel';
import type { MemoryParts } from '../operations/types.ts';
import { readIsItemHidden } from '../ports/read-is-item-hidden.ts';
import type { MemoryScope } from '../types.ts';

// Answers whether a record is one that this actor can't open: a memory item, or another feature's.
export function makeHiddenProbe(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items' | 'agents' | 'readIsHidden'>,
  actor: Pick<Actor, 'id'>,
): (source: SubjectRef) => Promise<boolean> {
  return async (source) => {
    const isHeld = await readIsItemHidden(tx, parts, actor, source);

    if (isHeld) {
      return true;
    }

    const isElsewhere = await parts.readIsHidden?.(tx.wired, actor, source);

    return isElsewhere ?? false;
  };
}
