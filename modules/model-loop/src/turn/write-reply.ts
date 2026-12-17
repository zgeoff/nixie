import type { WriteTx } from '@heynixie/core';
import type { ReplyItem, Thread } from '../types.ts';

// Delivers a reply in the caller's transaction and returns its receipt. A receiver that asks to
// wait throws, which rolls back the caller's writes; the next pass asks again.
export function writeReply(tx: WriteTx, thread: Thread, item: ReplyItem): string {
  const replied = thread.deliver(tx, item);

  if (replied.kind === 'wait') {
    throw new Error(`the thread ${thread.threadID} asked the reply to wait: ${replied.reason}`);
  }

  return replied.receipt;
}
