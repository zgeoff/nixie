import type { ReplyItem, Thread } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import type { LoopScope } from '../types.ts';

// Delivers a reply in the caller's transaction and returns its receipt. A receiver that asks to
// wait has rolled back its own writes; the throw rolls back the loop's, and the next round asks
// again.
export async function writeReply(
  tx: WriteTx<LoopScope>,
  thread: Thread,
  item: ReplyItem,
): Promise<string> {
  const received = await thread.deliver(tx.wired, item);

  if (received.kind === 'wait') {
    throw new Error(`the thread ${thread.threadID} asked the reply to wait: ${received.reason}`);
  }

  return received.receipt;
}
