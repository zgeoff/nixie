import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../../chat/types.ts';
import type { InboxRow } from '../types.ts';

// Every inbox of the thread, oldest first.
export function readThreadInboxes(
  tx: ReadTx<ChatScope>,
  threadID: string,
): Promise<readonly InboxRow[]> {
  return tx.db
    .selectFrom('conversation_inboxes')
    .selectAll()
    .where('thread_id', '=', threadID)
    .orderBy('opened_seq')
    .execute();
}
