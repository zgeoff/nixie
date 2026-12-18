import type { ReadTx } from '@heynixie/kernel';
import { toMessage } from '../messages/read-unread.ts';
import type { AnyMessageType, RecordQuery, RecordedMessage, ThreadsScope } from '../types.ts';

// One page of what the user's own view shows of a thread, oldest first. A backward page reads newest
// first and turns round.
export async function readRecordMessages(
  tx: ReadTx<ThreadsScope>,
  threadID: string,
  query: RecordQuery,
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<readonly RecordedMessage[]> {
  const isBackward = query.before !== undefined || query.isNewest === true;
  const direction = isBackward ? 'desc' : 'asc';
  const past = query.after === undefined ? '<' : '>';

  let select = tx.db
    .selectFrom('threads_messages')
    .selectAll()
    .where('thread_id', '=', threadID)
    .where('state', 'in', ['unread', 'taken', 'shown'])

    // What the service tells a thread is for whoever runs it.
    .where((eb) => eb.or([eb('type', '=', 'threads.text'), eb('sender', '!=', 'threads')]))
    .orderBy('seq', direction)
    .limit(query.limit);

  if (query.isForgotten === true) {
    select = select.where('is_forgotten', '=', 1);
  }

  if (query.isFromUser === true) {
    select = select.where('from_kind', '=', 'user');
  }

  if (query.messageID !== undefined) {
    select = select.where('message_id', '=', query.messageID);
  }

  const cursor = query.after ?? query.before;

  if (cursor !== undefined) {
    select = select.where('seq', past, (sub) =>
      sub.selectFrom('threads_messages').select('seq').where('message_id', '=', cursor),
    );
  }

  const rows = await select.execute();
  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  const messages = rows.map((row): RecordedMessage => {
    const payload = payloads.get(row.event_id);
    const unopened = payload?.kind === 'damaged' ? ('damaged' as const) : ('forgotten' as const);

    return Object.assign(toMessage(row, payload, types), {
      threadID: row.thread_id,
      sender: row.sender,
      state: payload?.kind === 'present' ? ('present' as const) : unopened,
    });
  });

  return isBackward ? messages.toReversed() : messages;
}
