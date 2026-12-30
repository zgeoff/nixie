import type { ReadTx } from '@heynixie/kernel';
import type { ReadRecord, RecordedMessage } from '@heynixie/threads';
import type { ChatScope } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';

// The message as the inbox that holds it keeps it, or null when none does. The page of a thread shows
// what every agent that ever took part in it kept, so each of their inboxes counts.
export async function readKeptMessage(
  tx: ReadTx<ChatScope>,
  messageID: string,
  readRecord: ReadRecord,
): Promise<RecordedMessage | null> {
  const participants = await tx.db
    .selectFrom('conversation_participants')
    .select('inbox_id')
    .orderBy('membership_id')
    .execute();

  const inboxIDs = new Set([CONVERSATION_THREAD_ID, ...participants.map((one) => one.inbox_id)]);

  for (const inboxID of inboxIDs) {
    const [message] = await readRecord(tx.wired, inboxID, {
      messageID,
      limit: 1,
      includesReference: true,
    });

    if (message !== undefined) {
      return message;
    }
  }

  return null;
}
