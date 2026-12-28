import type { WriteTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { ASSIGNMENT_SUBJECT, THREAD_KINDS } from './constants.ts';
import type { InboxRow, ThreadParts } from './types.ts';

// Records which turn read each delivery that no earlier turn did.
export async function writeTurnLinked(
  tx: WriteTx<ChatScope>,
  parts: Pick<ThreadParts, 'messages'>,
  inbox: InboxRow,
  turnID: string,
): Promise<void> {
  const unread = await tx.db
    .selectFrom('conversation_deliveries')
    .select(['copy_message_id', 'sender_key'])
    .where('inbox_id', '=', inbox.inbox_id)
    .where('turn_id', 'is', null)
    .execute();

  if (unread.length === 0) {
    return;
  }

  const states = await parts.messages.readDelivered(
    tx.wired,
    inbox.inbox_id,
    unread.map((row) => row.sender_key),
  );

  const read = unread.filter((row) => states.get(row.sender_key) === 'present');

  if (read.length === 0) {
    return;
  }

  await tx.append({
    kind: THREAD_KINDS.turnLinked,
    subject: { type: ASSIGNMENT_SUBJECT, id: inbox.assignment_id },
    clear: {
      inboxID: inbox.inbox_id,
      turnID,
      copyMessageIDs: read.map((row) => row.copy_message_id),
    },
  });
}
