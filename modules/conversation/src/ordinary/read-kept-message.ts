import type { ReadTx } from '@heynixie/kernel';
import type { ReadRecord, RecordedMessage } from '@heynixie/threads';
import type { ChatScope } from '../chat/types.ts';

export interface KeptMessageReads {
  readonly readRecord: ReadRecord;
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

  for (const participant of participants) {
    const [message] = await reads.readRecord(tx.wired, participant.inbox_id, {
      messageID,
      limit: 1,
    });

    if (message !== undefined) {
      return message;
    }
  }

  return null;
}
