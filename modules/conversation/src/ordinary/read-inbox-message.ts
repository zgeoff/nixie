import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { readCanonical } from './read-canonical.ts';
import type { HistoryQuery } from './read-history.ts';
import { readParticipation } from './read-participation.ts';
import type { OrdinaryMessage } from './types.ts';

interface InboxMessageQuery {
  readonly messageID: string;
  readonly inboxID: string;
}

export async function readInboxMessage(
  tx: ReadTx<ChatScope>,
  input: InboxMessageQuery,
  readHistoryPage: (
    tx: ReadTx<ChatScope>,
    query: HistoryQuery,
  ) => Promise<readonly OrdinaryMessage[]>,
): Promise<OrdinaryMessage | null> {
  // An agent that left keeps what it was sent, which still says the user's zone.
  const participant = await readParticipation(tx, input.inboxID, 'historical');

  if (participant === null) {
    return null;
  }

  const row = await tx.db
    .selectFrom('conversation_messages')
    .selectAll()
    .where('message_id', '=', input.messageID)
    .where('thread_id', '=', participant.threadID)
    .executeTakeFirst();

  const rows = row === undefined ? [] : [row];

  const [message] = await readCanonical(tx, rows);

  if (message?.recipientMembershipIDs.includes(participant.membershipID) === true) {
    return message;
  }

  const shared = await tx.db
    .selectFrom('conversation_shares')
    .select('message_id')
    .where('membership_id', '=', participant.membershipID)
    .where('message_id', '=', input.messageID)
    .executeTakeFirst();

  if (shared === undefined) {
    return null;
  }

  const [earlier] =
    message === undefined
      ? await readHistoryPage(tx, {
          threadID: participant.threadID,
          messageID: input.messageID,
        })
      : [message];

  return earlier ?? null;
}
