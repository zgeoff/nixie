import type { ActionOrigin, ApplyTx, NoIntent } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE, findAskingThread } from '@heynixie/threads';
import { MEMORY_ITEM_TYPE, SURFACED_KIND } from '../constants.ts';
import { toItemID } from '../items/to-item-id.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { SurfacedClear } from '../state/parse-surfaced-clear.ts';
import type { MemoryScope, RecalledItem } from '../types.ts';

export interface Surfaced {
  readonly items: readonly Pick<RecalledItem, 'itemID' | 'wordsVersion' | 'search'>[];
  readonly reason: SurfacedClear['reason'];
  readonly threadID: string | null;
}

// Counts each fact that the assistant was shown. The owner's own reads count for nothing.
export async function writeSurfaced(
  tx: ApplyTx<MemoryScope, NoIntent>,
  parts: MemoryParts,
  surfaced: Surfaced,
): Promise<void> {
  if (parts.isOwner(tx.action.actor)) {
    return;
  }

  for (const item of surfaced.items) {
    await tx.append({
      kind: SURFACED_KIND,
      subject: { type: MEMORY_ITEM_TYPE, id: toItemID(item.itemID) },
      clear: {
        reason: surfaced.reason,
        version: item.wordsVersion,
        threadID: surfaced.threadID,
        score: item.search?.score ?? null,
      } satisfies SurfacedClear,
    });
  }
}

// The thread that reads a recall's result, or null when a script reads it, because the model may
// never see it there. A script's cause names its own thread before the one that started it.
export function findReadingThread(action: Pick<ActionOrigin, 'cause'>): string | null {
  const threads = action.cause.filter((subject) => subject.type === THREAD_SUBJECT_TYPE);

  return threads.length > 1 ? null : findAskingThread(action.cause);
}
