import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope, VersionWriter } from '../types.ts';

// Who asks for the change, with the model that a thread runs on. The owner's own change names no
// thread.
export async function readWriter(
  tx: ApplyTx<MemoryScope, NoIntent>,
  parts: MemoryParts,
): Promise<VersionWriter> {
  const byOwner = parts.isOwner(tx.action.actor);
  const threadID = byOwner ? null : findAskingThread(tx.action.cause);
  const running = threadID === null ? null : await parts.readThreadModel(tx.wired, threadID);

  return { byOwner, threadID, model: running?.model ?? null };
}
