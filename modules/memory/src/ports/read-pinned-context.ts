import { formatMessageTime, makeFenceSource } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import { makeDayFormatter } from '../context/make-day-formatter.ts';
import { renderPinnedMemory } from '../context/render-pinned-memory.ts';
import { readPinnedItems } from '../operations/reads/read-pinned-items.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';

interface SessionView {
  readonly threadID: string;
  readonly conversationThreadID: string;
  readonly zone: string;
  readonly newID: () => string;
}

export async function readPinnedContext(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  view: SessionView,
): Promise<string | null> {
  const pins = await readPinnedItems(tx, parts, null);

  return renderPinnedMemory(pins, {
    threadID: view.threadID,
    conversationThreadID: view.conversationThreadID,
    ownerName: parts.ownerName,
    formatDay: makeDayFormatter(view.zone, tx.nowMs),
    formatTime: (atMs) => formatMessageTime(atMs, view.zone, tx.nowMs),
    newFence: makeFenceSource(view.newID),
  });
}
