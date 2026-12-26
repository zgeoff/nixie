import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope, ChatTables } from '../types.ts';

export function readQuietRow(
  tx: Pick<ReadTx<ChatScope>, 'db'>,
  waitID: string,
): Promise<ChatTables['conversation_quiet'] | undefined> {
  return tx.db
    .selectFrom('conversation_quiet')
    .selectAll()
    .where('wait_id', '=', waitID)
    .executeTakeFirst();
}
