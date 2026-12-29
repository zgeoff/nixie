import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { readCanonical } from './read-canonical.ts';
import type { Participant } from './types.ts';

export async function readLaterPeerMessages(
  tx: ReadTx<ChatScope>,
  member: Participant,
  afterSeq: number,
): Promise<readonly string[]> {
  const rows = await tx.db
    .selectFrom('conversation_messages')
    .selectAll()
    .where('thread_id', '=', member.threadID)
    .where('seq', '>', afterSeq)
    .where('is_user_only', '=', 0)
    .orderBy('seq')
    .execute();

  const messages = await readCanonical(tx, rows);

  return messages.flatMap((message) =>
    message.words !== null &&
    message.author.kind === 'agent' &&
    message.author.agentID !== member.agentID &&
    message.recipientMembershipIDs.includes(member.membershipID)
      ? [message.messageID]
      : [],
  );
}
