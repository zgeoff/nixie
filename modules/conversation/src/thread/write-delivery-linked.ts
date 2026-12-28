import type { WriteTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { THREAD_KINDS, THREAD_SUBJECT } from './constants.ts';

export interface LinkedDelivery {
  readonly threadID: string;

  // The published message.
  readonly messageID: string;
  readonly inboxID: string;

  // The message as that inbox holds it.
  readonly copyMessageID: string;
  readonly senderKey: string;
}

export async function writeDeliveryLinked(
  tx: WriteTx<ChatScope>,
  delivery: LinkedDelivery,
): Promise<void> {
  await tx.append({
    kind: THREAD_KINDS.delivered,
    subject: { type: THREAD_SUBJECT, id: delivery.threadID },
    clear: {
      messageID: delivery.messageID,
      inboxID: delivery.inboxID,
      copyMessageID: delivery.copyMessageID,
      senderKey: delivery.senderKey,
    },
  });
}
