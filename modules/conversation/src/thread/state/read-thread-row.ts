import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../../chat/types.ts';
import type { ThreadRow } from '../types.ts';

export function readThreadRow(
  tx: ReadTx<ChatScope>,
  threadID: string,
): Promise<ThreadRow | undefined> {
  return tx.db
    .selectFrom('conversation_threads')
    .selectAll()
    .where('thread_id', '=', threadID)
    .executeTakeFirst();
}
