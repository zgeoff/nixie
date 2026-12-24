import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';

// Whether a message of the user's that wakes the thread came after the place in the log.
export async function readHasUserWake(
  tx: ReadTx<ThreadsScope>,
  threadID: string,
  afterSeq: number,
): Promise<boolean> {
  const found = await tx.db
    .selectFrom('threads_messages')
    .select('message_id')
    .where('thread_id', '=', threadID)
    .where('state', '=', 'unread')
    .where('from_kind', '=', 'user')
    .where('wakes', '=', 1)
    .where('seq', '>', afterSeq)
    .executeTakeFirst();

  return found !== undefined;
}
