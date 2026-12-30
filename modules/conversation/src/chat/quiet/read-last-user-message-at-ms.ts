import type { ModelThreads } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import type { ChatScope } from '../types.ts';

// When the user last wrote to any agent of the conversation, or null for never. A message can stand in
// the first agent's inbox alone.
export async function readLastUserMessageAtMs(
  tx: ReadTx<ChatScope>,
  readRecord: ModelThreads['readRecord'],
): Promise<number | null> {
  const posted = await tx.db
    .selectFrom('conversation_messages')
    .select('at_ms')
    .where('thread_id', '=', CONVERSATION_THREAD_ID)
    .where(sql`json_extract(metadata, '$.author.kind')`, '=', 'user')
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  const [said] = await readRecord(tx.wired, CONVERSATION_THREAD_ID, {
    isNewest: true,
    isFromUser: true,
    limit: 1,
  });

  const times = [posted?.at_ms, said?.atMs].filter((atMs) => atMs !== undefined);

  return times.length === 0 ? null : Math.max(...times);
}
