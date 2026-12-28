import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../../chat/types.ts';
import type { ReplyWait } from '../write-wait-released.ts';

// Whether the recipient already waits, itself or through others, to hear from the waiter.
export async function readIsWaitCycle(tx: ReadTx<ChatScope>, wait: ReplyWait): Promise<boolean> {
  const seen = new Set<string>();

  let frontier = [wait.recipientInboxID];

  while (frontier.length > 0) {
    if (frontier.includes(wait.waiterInboxID)) {
      return true;
    }

    for (const inboxID of frontier) {
      seen.add(inboxID);
    }

    const rows = await tx.db
      .selectFrom('conversation_waits')
      .select('recipient_inbox_id')
      .where('waiter_inbox_id', 'in', frontier)
      .execute();

    frontier = rows.map((row) => row.recipient_inbox_id).filter((inboxID) => !seen.has(inboxID));
  }

  return false;
}
