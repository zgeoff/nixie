import type { ReadTx } from '@heynixie/kernel';
import type { AnyMessageType, Message, ThreadsScope } from '../types.ts';
import { readOpenedMessages } from './read-opened-messages.ts';

// The messages no step has taken, oldest first, with what each says, or null once that was erased.
export async function readUnread(
  tx: ReadTx<ThreadsScope>,
  threadID: string,
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<readonly Message[]> {
  const rows = await tx.db
    .selectFrom('threads_messages')
    .selectAll()
    .where('thread_id', '=', threadID)
    .where('state', '=', 'unread')
    .orderBy('seq')
    .execute();

  return readOpenedMessages(tx, rows, types);
}
