import type { ModelThreads } from '@heynixie/agent';
import type { WiredTx } from '@heynixie/kernel';
import type { OrdinaryReceipt } from './types.ts';

interface PostDeliveries {
  readonly receipt: OrdinaryReceipt;
  readonly wokenInboxIDs: readonly string[];
}

export async function writePostInterruptions(
  wired: WiredTx,
  post: PostDeliveries,
  chat: Pick<ModelThreads, 'interruptDraft'>,
): Promise<void> {
  for (const inboxID of post.wokenInboxIDs) {
    await chat.interruptDraft(wired, inboxID, {
      type: 'conversation.message',
      id: post.receipt.messageID,
    });
  }
}
