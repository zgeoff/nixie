import type { ReadTx } from '@heynixie/kernel';
import type { ReadRecord } from '@heynixie/threads';
import type { ChatScope } from '../chat/types.ts';
import { readParticipation } from './read-participation.ts';

interface InboxMessage {
  readonly inboxID: string;
  readonly messageID: string;
}

// A canonical message takes its place in a participant's stretch from that participant's
// delivery, or from the original reply if they wrote it.
export async function readInboxMessageSeq(
  tx: ReadTx<ChatScope>,
  input: InboxMessage,
  readRecord: ReadRecord,
): Promise<number | null> {
  const participant = await readParticipation(tx, input.inboxID, 'historical');

  if (participant === null) {
    return null;
  }

  const row = await tx.db
    .selectFrom('conversation_messages')
    .select('source_message_id')
    .where('thread_id', '=', participant.threadID)
    .where('message_id', '=', input.messageID)
    .where('is_user_only', '=', 0)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  if (row.source_message_id !== null) {
    const [reply] = await readRecord(tx.wired, input.inboxID, {
      messageID: row.source_message_id,
      limit: 1,
    });

    if (reply !== undefined) {
      return reply.seq;
    }
  }

  const [delivery] = await readRecord(tx.wired, input.inboxID, {
    delivery: { sender: 'conversation', key: input.messageID },
    limit: 1,
  });

  return delivery?.seq ?? null;
}
