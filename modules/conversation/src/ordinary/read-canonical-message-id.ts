import type { ReadTx } from '@heynixie/kernel';
import type { ReadRecord } from '@heynixie/threads';
import type { ChatScope } from '../chat/types.ts';
import { readParticipation } from './read-participation.ts';

interface InboxMessage {
  readonly inboxID: string;
  readonly messageID: string;
}

// The thread's own message that a participant heard or wrote as this one, or null when the thread
// has none, as for a message from before the thread kept its own.
export async function readCanonicalMessageID(
  tx: ReadTx<ChatScope>,
  input: InboxMessage,
  readRecord: ReadRecord,
): Promise<string | null> {
  const participant = await readParticipation(tx, input.inboxID, 'historical');

  if (participant === null) {
    return null;
  }

  const reply = await tx.db
    .selectFrom('conversation_messages')
    .select('message_id')
    .where('thread_id', '=', participant.threadID)
    .where('source_message_id', '=', input.messageID)
    .where('is_user_only', '=', 0)
    .executeTakeFirst();

  if (reply !== undefined) {
    return reply.message_id;
  }

  const [delivery] = await readRecord(tx.wired, input.inboxID, {
    messageID: input.messageID,
    includesReference: true,
    limit: 1,
  });

  const reference = delivery?.reference;

  return reference?.type === 'conversation.message' ? reference.id : null;
}
