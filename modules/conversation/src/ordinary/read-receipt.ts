import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import type { OrdinaryReceipt } from './types.ts';

export async function readReceipt(
  tx: ReadTx<ChatScope>,
  key: string,
): Promise<OrdinaryReceipt | null> {
  const row = await tx.db
    .selectFrom('conversation_messages')
    .select(['thread_id', 'message_id', 'wakes', 'wake_limit_reached'])
    .where('receipt_key', '=', tx.fingerprint(key))
    .executeTakeFirst();

  return row === undefined
    ? null
    : {
        threadID: row.thread_id,
        messageID: row.message_id,
        wakes: row.wakes === 1,
        wakeLimitReached: row.wake_limit_reached === 1,
      };
}
