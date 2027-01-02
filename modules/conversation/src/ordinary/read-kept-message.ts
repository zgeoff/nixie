import type { ReadTx, WiredRead } from '@heynixie/kernel';
import type { ReadRecord, RecordedMessage } from '@heynixie/threads';
import type { ChatScope } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';

export interface KeptMessageReads {
  readonly readRecord: ReadRecord;

  // Whether the store holds the inbox of the one conversation.
  readonly readIsOpen: (wired: WiredRead) => Promise<boolean>;
}

// The message as the inbox that holds it keeps it, or null when none does. The page of a thread shows
// what every agent that ever took part in it kept, so each of their inboxes counts.
export async function readKeptMessage(
  tx: ReadTx<ChatScope>,
  messageID: string,
  reads: KeptMessageReads,
): Promise<RecordedMessage | null> {
  const participants = await tx.db
    .selectFrom('conversation_participants')
    .select('inbox_id')
    .orderBy('membership_id')
    .execute();

  // An inbox from before threads can hold messages while no agent takes part in it yet.
  const isOpen = await reads.readIsOpen(tx.wired);

  const original = isOpen ? [CONVERSATION_THREAD_ID] : [];

  const inboxIDs = new Set([...original, ...participants.map((one) => one.inbox_id)]);

  for (const inboxID of inboxIDs) {
    const [message] = await reads.readRecord(tx.wired, inboxID, { messageID, limit: 1 });

    if (message !== undefined) {
      return message;
    }
  }

  return null;
}
