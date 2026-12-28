import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../../chat/types.ts';
import type { InboxRow } from '../types.ts';

export function readInboxRow(
  tx: ReadTx<ChatScope>,
  inboxID: string,
): Promise<InboxRow | undefined> {
  return tx.db
    .selectFrom('conversation_inboxes')
    .selectAll()
    .where('inbox_id', '=', inboxID)
    .executeTakeFirst();
}
