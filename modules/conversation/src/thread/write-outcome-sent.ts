import type { WriteTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { readMembershipID } from './state/read-membership-id.ts';
import { readReplyReaders } from './state/read-reply-readers.ts';
import type { InboxRow, ThreadParts } from './types.ts';
import { writeDeliveryLinked } from './write-delivery-linked.ts';

export interface Outcome {
  // The check that ended.
  readonly inbox: InboxRow;
  readonly recipientInboxID: string;
  readonly state: 'finished' | 'failed' | 'stopped';
  readonly messageID: string | null;
  readonly text: string | null;
  readonly wake: boolean;
}

// Tells one inbox how a check came out, with the reply's words only for a reader of it. An inbox
// that has ended hears nothing, and the outcome stays with the check.
export async function writeOutcomeSent(
  tx: WriteTx<ChatScope>,
  parts: Pick<ThreadParts, 'messages'>,
  outcome: Outcome,
): Promise<void> {
  const inbox = outcome.inbox;

  const membershipID = await readMembershipID(tx, outcome.recipientInboxID);
  const readerIDs = await readReplyReaders(tx, inbox);

  const isReader = membershipID !== null && readerIDs.includes(membershipID);
  const text = isReader ? outcome.text : null;
  const senderKey = `return/${inbox.assignment_id}`;

  const delivered = await parts.messages.deliver(tx.wired, outcome.recipientInboxID, 'returned', {
    key: senderKey,
    value: {
      threadID: inbox.thread_id,
      state: outcome.state,
      ...(text === null ? {} : { text }),
    },
    wake: outcome.wake,
    from: { thread: inbox.inbox_id },
  });

  // A copy of the reply's words is forgotten with the reply.
  if (delivered.kind === 'accepted' && outcome.messageID !== null && text !== null) {
    await writeDeliveryLinked(tx, {
      threadID: inbox.thread_id,
      messageID: outcome.messageID,
      inboxID: outcome.recipientInboxID,
      copyMessageID: delivered.messageID,
      senderKey,
    });
  }
}
