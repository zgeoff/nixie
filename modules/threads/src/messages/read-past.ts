import type { ReadTx } from '@heynixie/kernel';
import type { AnyMessageType, Message, ThreadsScope } from '../types.ts';
import { readOpenedMessages } from './read-opened-messages.ts';

export interface PastQuery {
  readonly threadID: string;
  readonly afterMessageID: string | null;
  readonly limit: number;
}

// What the thread heard and said, oldest first, after one message. A message it has yet to take, or
// one it got another way, is no part of it.
export async function readPast(
  tx: ReadTx<ThreadsScope>,
  query: PastQuery,
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<readonly Message[]> {
  const after =
    query.afterMessageID === null
      ? undefined
      : await tx.db
          .selectFrom('threads_messages')
          .select('seq')
          .where('message_id', '=', query.afterMessageID)
          .where('thread_id', '=', query.threadID)
          .executeTakeFirst();

  // A page that starts nowhere in the thread would skip some of its past without a word.
  if (query.afterMessageID !== null && after === undefined) {
    throw new Error(`the thread ${query.threadID} has no message ${query.afterMessageID}`);
  }

  const rows = await tx.db
    .selectFrom('threads_messages')
    .selectAll()
    .where('thread_id', '=', query.threadID)
    .where('state', '=', 'taken')
    .where('seq', '>', after?.seq ?? 0)
    .orderBy('seq')
    .limit(query.limit)
    .execute();

  return readOpenedMessages(tx, rows, types);
}
